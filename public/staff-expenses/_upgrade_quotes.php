<?php
declare(strict_types=1);
require_once __DIR__ . '/_upgrade_catalog.php';
require_once __DIR__ . '/_upgrade_pdf.php';

function portal_upgrade_email(array $user): string
{
    return portal_normalize_company_email((string) ($user['email'] ?? '')) ?? '';
}

const IFEEL_UPGRADE_TECH_TEAM = '1461383';
const IFEEL_UPGRADE_ARIK = 'arik@i-feel.co.il';
const IFEEL_UPGRADE_NEVER_COPY = 'oren@i-feel.co.il';

function portal_upgrade_actor_allowed(array $user, ?callable $teamLoader = null): bool
{
    $email = portal_upgrade_email($user);
    if ($email === '' || in_array($email, [IFEEL_UPGRADE_NEVER_COPY, 'tech@i-feel.co.il', 'myhome@i-feel.co.il', 'office@i-feel.co.il'], true)) {
        return false;
    }
    if (in_array($email, [IFEEL_UPGRADE_ARIK, 'support@i-feel.co.il'], true)) {
        return true;
    }
    try {
        $result = $teamLoader !== null ? $teamLoader() : portal_handover_monday_request(
            'query UpgradeTechnicians($ids: [ID!]) { teams(ids: $ids) { id users { email status kind } } }',
            ['ids' => [IFEEL_UPGRADE_TECH_TEAM]]
        );
    } catch (Throwable $error) {
        // A timeout or missing teams:read never degrades to domain-based access.
        return false;
    }
    foreach (($result['data']['teams'] ?? []) as $team) {
        if ((string) ($team['id'] ?? '') !== IFEEL_UPGRADE_TECH_TEAM) { continue; }
        foreach (($team['users'] ?? []) as $member) {
            if (strcasecmp((string) ($member['email'] ?? ''), $email) === 0
                && strtoupper((string) ($member['status'] ?? '')) === 'ACTIVE'
                && in_array(strtolower((string) ($member['kind'] ?? '')), ['member', 'admin'], true)) {
                return true;
            }
        }
    }
    return false;
}

function portal_upgrade_can_send(array $user, ?callable $teamLoader = null): bool
{
    // A deployment without a configured private PDF runtime is initially read-only.
    return getenv('IFEEL_UPGRADE_PDF_SEND_ENABLED') === '1' && portal_upgrade_actor_allowed($user, $teamLoader);
}

function portal_upgrade_recipients(string $resident, string $sender): array
{
    $resident = strtolower(trim($resident));
    if (!filter_var($resident, FILTER_VALIDATE_EMAIL) || substr($resident, -strlen('@i-feel.co.il')) === '@i-feel.co.il') {
        throw new RuntimeException('נדרשת כתובת דוא״ל חיצונית תקינה של הדייר כפי שרשומה במאנדיי.');
    }
    $copies = [IFEEL_UPGRADE_ARIK];
    if (!in_array($sender, [IFEEL_UPGRADE_NEVER_COPY, 'support@i-feel.co.il', IFEEL_UPGRADE_ARIK], true)) { $copies[] = $sender; }
    return array_values(array_unique(array_merge([$resident], $copies)));
}

function portal_upgrade_can_view(array $quote, array $user): bool
{
    $email = portal_upgrade_email($user);
    return $email !== '' && (in_array($email, ['oren@i-feel.co.il', 'support@i-feel.co.il', 'arik@i-feel.co.il'], true) || $email === ($quote['created_by'] ?? ''));
}

function portal_upgrade_root(): string
{
    $path = portal_storage_root() . DIRECTORY_SEPARATOR . 'upgrade-quotes';
    portal_ensure_directory($path); return $path;
}

function portal_upgrade_file(string $id): string
{
    if (!preg_match('/^[a-f0-9]{32}$/D', $id)) { throw new InvalidArgumentException('מספר הצעה אינו תקין.'); }
    return portal_upgrade_root() . DIRECTORY_SEPARATOR . $id . '.json';
}

function portal_upgrade_load(string $id, array $user): array
{
    $quote = portal_json_read(portal_upgrade_file($id));
    if ($quote === [] || !portal_upgrade_can_view($quote, $user)) { throw new RuntimeException('ההצעה לא נמצאה או אינה מורשית לצפייה.'); }
    return $quote;
}

function portal_upgrade_money(int $cents): string
{
    return number_format($cents / 100, 2) . ' ₪';
}

function portal_upgrade_form_fields(string $action): void
{
    echo '<input type="hidden" name="csrf" value="' . portal_h(portal_csrf_token()) . '"><input type="hidden" name="action" value="' . portal_h($action) . '">';
}

function portal_upgrade_send(string $id, array $user, ?callable $mailer = null, ?callable $residentLoader = null, ?callable $renderer = null, ?callable $teamLoader = null): array
{
    if (!portal_upgrade_can_send($user, $teamLoader)) { throw new RuntimeException('רק טכנאי מזוהה בצוות המתקינים או מנהל השירות יכולים לשלוח, כשהשליחה מופעלת.'); }
    $sender = portal_upgrade_email($user);
    $path = portal_upgrade_file($id);
    $lock = fopen($path . '.lock', 'c');
    if ($lock === false || !flock($lock, LOCK_EX)) { throw new RuntimeException('ההצעה בטיפול. נסה שוב מאוחר יותר.'); }
    try {
        $q = portal_upgrade_load($id, $user);
        if (($q['send_started_at'] ?? '') !== '') { throw new RuntimeException('כבר בוצע ניסיון שליחה. בדוק את הסטטוס לפני שליחה נוספת.'); }
        $r = $q['resident'];
        $fresh = $residentLoader !== null ? $residentLoader($r) : portal_handover_resident($r['project_id'], $r['item_id'], true);
        if (($fresh['email'] ?? '') !== $r['email'] || ($fresh['name'] ?? '') !== $r['name'] || !filter_var($r['email'], FILTER_VALIDATE_EMAIL)) {
            throw new RuntimeException('פרטי הלקוח במאנדיי השתנו או חסר דוא״ל תקין. יש ליצור הצעה מעודכנת.');
        }
        $recipients = portal_upgrade_recipients($r['email'], $sender);
        // Generate a single local PDF before recording a send attempt. A render failure is retryable
        // and never invokes a mail transporter.
        $attachment = portal_upgrade_create_pdf($q, $renderer);
        $q['pdf_sha256'] = $attachment['sha256'];
        // Reserve before mail: concurrent clicks or ambiguous transport failures never auto-resend.
        $q['approved_by'] = portal_upgrade_email($user); $q['approved_at'] = gmdate('c');
        $q['send_started_at'] = gmdate('c'); $q['deliveries'] = [];
        foreach ($recipients as $email) {
            $q['deliveries'][$email] = 'pending';
        }
        $q['status'] = 'sending'; portal_json_write($path, $q);
        $mailer = $mailer ?? 'portal_send_mail_with_attachments';
        foreach (array_keys($q['deliveries']) as $email) {
            $q['deliveries'][$email] = 'attempting'; portal_json_write($path, $q);
            try {
                $text = 'מצורפת הצעת השדרוג המלאה בקובץ PDF אחד. סה״כ כולל מע״מ: '
                    . portal_upgrade_money($q['pricing']['total_cents'])
                    . "\nלאישור ההצעה יש לשלוח הודעה ל־" . IFEEL_UPGRADE_ARIK . ' ולציין את מספר ההצעה ' . $q['number']
                    . ". ההצעה אינה הזמנה או חיוב.";
                $accepted = $mailer($email, 'I FEEL — הצעת שדרוג ' . $q['number'], $text, [$attachment], null);
                $q['deliveries'][$email] = $accepted ? 'accepted_by_transport' : 'failed';
            } catch (Throwable $error) { $q['deliveries'][$email] = 'unknown'; }
            portal_json_write($path, $q);
        }
        $q['status'] = count(array_filter($q['deliveries'], static function ($s) { return $s !== 'accepted_by_transport'; })) === 0 ? 'submitted_to_mail' : 'delivery_review_required';
        portal_json_write($path, $q);
        portal_audit('upgrade_quote_send', ['quote_id' => $id, 'status' => $q['status']]);
        return $q;
    } finally { flock($lock, LOCK_UN); fclose($lock); }
}

function portal_upgrade_assert_review(array $resident, array $pricing, string $shownEmail, string $shownTotal): void
{
    if ($shownEmail !== ($resident['email'] ?? '') || $shownTotal !== (string) ($pricing['total_cents'] ?? '')) {
        throw new RuntimeException('הנמען או המחיר השתנו. יש להציג תחילה את הפרטים המעודכנים.');
    }
}

function portal_upgrade_work_type(string $kind, array $pricing): string
{
    if (!in_array($kind, ['general', 'scene_only', 'ac_ir', 'glass_socket'], true)) {
        throw new InvalidArgumentException('יש לבחור סוג שדרוג תקין.');
    }
    $ids = array_column($pricing['lines'], 'id');
    if ($kind === 'scene_only' && ($ids !== [] || $pricing['hours'] < 1)) {
        throw new InvalidArgumentException('שינוי תרחישים דורש שעות עבודה ואינו כולל ציוד.');
    }
    if ($kind === 'ac_ir' && !in_array('sensibo', $ids, true)) {
        throw new InvalidArgumentException('נדרש לבחור כמות ליחידת שליטה במזגן.');
    }
    if ($kind === 'glass_socket' && array_intersect($ids, ['socket1', 'socket2', 'usb']) === []) {
        throw new InvalidArgumentException('נדרש לבחור דגם שקע וכמות.');
    }
    return $kind;
}

function portal_upgrade_handle_post(array $user): void
{
    portal_verify_csrf();
    if (!portal_upgrade_actor_allowed($user)) { throw new RuntimeException('נדרשת כניסה של טכנאי מצוות המתקינים או מנהל השירות.'); }
    $action = portal_post('action', 60);
    if ($action === 'upgrade_send') {
        if (portal_post('approve', 10) !== 'yes') { throw new RuntimeException('יש לאשר את ההצעה והנמענים.'); }
        $id = portal_post('quote_id', 32); portal_upgrade_send($id, $user);
        portal_redirect(['tab' => 'quotes', 'quote' => $id]);
    }
    if ($action !== 'upgrade_create') { throw new InvalidArgumentException('פעולה לא מוכרת.'); }
    $token = portal_post('submission_token', 64);
    if (!isset($_SESSION['upgrade_submission']) || !hash_equals($_SESSION['upgrade_submission'], $token)) {
        throw new RuntimeException('הטופס כבר נשמר או פג תוקפו. יש לרענן.');
    }
    if (portal_post('compatible', 10) !== 'yes') { throw new RuntimeException('יש לאשר התאמה לתשתית הקיימת.'); }
    $resident = portal_handover_resident(portal_post('project', 128), portal_post('resident', 20), true);
    if (!filter_var($resident['email'], FILTER_VALIDATE_EMAIL)) { throw new RuntimeException('ללקוח אין כתובת דוא״ל תקינה במאנדיי.'); }
    $quantities = $_POST['quantity'] ?? [];
    if (!is_array($quantities)) { throw new InvalidArgumentException('בחירת הציוד אינה תקינה.'); }
    $pricing = portal_upgrade_calculate($quantities, portal_post('hours', 2), portal_post('labor_mode', 30), portal_post('contract_verified', 10) === 'yes');
    $workType = portal_upgrade_work_type(portal_post('work_type', 20), $pricing);
    $scope = portal_post('scope', 2000);
    if ($scope === '') { throw new InvalidArgumentException('יש לציין את הנחיית אריק או הטכנאי והעבודה המבוקשת.'); }
    $id = bin2hex(random_bytes(16));
    $q = ['id' => $id, 'number' => 'V03-' . date('Ymd') . '-' . strtoupper(substr($id, 0, 8)), 'created_at' => gmdate('c'), 'created_by' => portal_upgrade_email($user), 'resident' => $resident, 'pricing' => $pricing, 'work_type' => $workType, 'scope' => $scope, 'status' => 'awaiting_manager_approval', 'compatible_confirmed' => true];
    $sendNow = portal_post('intent', 20) === 'send';
    if ($sendNow) {
        if (!portal_upgrade_can_send($user)) { throw new RuntimeException('אין הרשאת שליחה פעילה.'); }
        portal_upgrade_assert_review($resident, $pricing, portal_post('reviewed_email', 254), portal_post('reviewed_total', 24));
    }
    portal_json_write(portal_upgrade_file($id), $q); unset($_SESSION['upgrade_submission']);
    portal_audit('upgrade_quote_created', ['quote_id' => $id]);
    if ($sendNow) {
        try {
            portal_upgrade_send($id, $user);
        } catch (Throwable $error) {
            portal_flash_set('error', $error instanceof RuntimeException ? $error->getMessage() : 'לא ניתן לשלוח. בדקו את מצב ההצעה לפני ניסיון נוסף.');
        }
    }
    portal_redirect(['tab' => 'quotes', 'quote' => $id]);
}

function portal_upgrade_document(array $q, bool $email = false): string
{
    $p = $q['pricing']; $r = $q['resident'];
    $asset = static function (string $path) use ($email): string { return ($email && substr($path, 0, 1) === '/' ? 'https://i-feel.co.il' : '') . $path; };
    ob_start(); ?>
    <article class="upgrade-document" dir="rtl" style="font-family:Arial,sans-serif;color:#183c43;background:#fff;max-width:900px;margin:auto;line-height:1.7;padding:24px">
      <img src="<?= portal_h($asset('/assets/ifeel-logo.png')) ?>" alt="I FEEL" width="120">
      <h1>שדרוג חכם לבית הקיים</h1>
      <p><?= portal_h($r['name']) ?> · <?= portal_h($r['project_title']) ?> · דירה <?= portal_h($r['apartment']) ?><br>הצעה <?= portal_h($q['number']) ?> · <?= portal_h(substr($q['created_at'], 0, 10)) ?></p>
      <img src="<?= portal_h($asset('/gp9/assets/gp9-interior-wall.jpg')) ?>" alt="בית חכם — תמונת אווירה להמחשה" width="600" style="max-width:100%;height:auto">
      <h2>סה״כ: <?= portal_upgrade_money($p['total_cents']) ?> כולל מע״מ</h2>
      <p>מחירון <?= portal_upgrade_money($p['net_cents']) ?> לפני מע״מ · הנחה 0% · חיסכון 0.00 ₪</p>
      <h2>תוכן העניינים</h2><ol><li>אודות I FEEL</li><li>הציוד הנבחר ותיאור המוצרים</li><li>העבודה המבוקשת והתמחור</li><li>סיכום מסחרי ותנאים</li><li>מפרטי המוצרים</li></ol>
      <h2>אודות I FEEL</h2><p>I FEEL מתמחה בתכנון, התקנה ותחזוקה של מערכות בית חכם ובקרת מבנה. הצעה זו מיועדת לדיירי יזמים ולבתים קיימים, לשיפור השליטה בתאורה, במיזוג ובתרחישי הבית באמצעות תשתית מתאימה קיימת.</p>
      <?php if ($p['lines'] !== []): ?><h2>הציוד הנבחר</h2><?php endif; ?>
      <?php foreach ($p['lines'] as $line): ?>
        <section><h3><?= portal_h($line['name']) ?></h3><img src="<?= portal_h($asset($line['image'])) ?>" alt="<?= portal_h($line['name']) ?>" width="220" style="max-width:100%;height:auto"><p><?= portal_h($line['description']) ?></p><p><?= portal_h($line['model']) ?> · כמות <?= $line['quantity'] ?> · לאחר הנחה: <?= portal_upgrade_money($line['total_cents']) ?> לפני מע״מ</p></section>
      <?php endforeach; ?>
      <h2>העבודה המבוקשת והתמחור</h2><p><?= nl2br(portal_h($q['scope'])) ?></p>
      <table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr><th>פריט / דגם</th><th>כמות</th><th>מחירון ליחידה</th><th>הנחה</th><th>מחיר יחידה לאחר הנחה</th><th>סכום שורה</th></tr></thead><tbody>
      <?php foreach ($p['lines'] as $line): ?><tr><td><?= portal_h($line['name'] . ' / ' . $line['model']) ?></td><td><?= $line['quantity'] ?></td><td><?= portal_upgrade_money($line['cents']) ?></td><td>0%</td><td><?= portal_upgrade_money($line['cents']) ?></td><td><?= portal_upgrade_money($line['total_cents']) ?></td></tr><?php endforeach; ?>
      <?php if ($p['hours'] > 0 && $p['mode'] === 'standard'): ?><tr><td>שעת עבודה ראשונה — התקנה ותכנות</td><td>1</td><td>598.00 ₪</td><td>0%</td><td>598.00 ₪</td><td>598.00 ₪</td></tr>
        <?php if ($p['hours'] > 1): ?><tr><td>שעות עבודה נוספות</td><td><?= $p['hours'] - 1 ?></td><td>398.00 ₪</td><td>0%</td><td>398.00 ₪</td><td><?= portal_upgrade_money(($p['hours'] - 1) * 39800) ?></td></tr><?php endif; ?>
      <?php elseif ($p['hours'] > 0): ?><tr><td>תכנות תרחישים בהסכם שירות תקף</td><td><?= $p['hours'] ?></td><td>250.00 ₪</td><td>0%</td><td>250.00 ₪</td><td><?= portal_upgrade_money($p['labor_cents']) ?></td></tr><?php endif; ?>
      </tbody></table>
      <?php if ($p['hours'] === 0): ?><p>הצעה לאספקת הציוד בלבד. התקנה ותכנות אינם כלולים.</p><?php endif; ?>
      <h2>סיכום מסחרי ותנאים</h2><p>סך מחירון: <?= portal_upgrade_money($p['net_cents']) ?><br>הנחה: 0.00 ₪<br>לאחר הנחה ולפני מע״מ: <?= portal_upgrade_money($p['net_cents']) ?><br>מע״מ <?= $p['vat_percent'] ?>%: <?= portal_upgrade_money($p['vat_cents']) ?><br><strong>לתשלום: <?= portal_upgrade_money($p['total_cents']) ?></strong></p>
      <p>אחריות: שנה. אספקה ועבודה בתיאום ובכפוף לאישור הזמנה. ההצעה כוללת רק את הציוד ואת שעות העבודה המפורטים; כל תוספת דורשת אישור נפרד. דגמים וגימורים סופיים ייקבעו בהזמנה לפי ההתאמה הטכנית. עבודות חשמל יבוצעו בידי בעל רישיון מתאים.</p>
      <p>השדרוג מבוסס על תשתית קיימת מתאימה; אינו כולל KNX, חציבה, השחלות, שינוי לוח או תשתית חדשה. תמונות המוצרים להמחשה של הדגמים או הגימורים המתוארים.</p>
      <p><a href="https://i-feel.co.il/general-terms/">תנאים כלליים — מסלול Z-Wave</a></p>
      <?php if ($p['lines'] !== []): ?><h2>מפרטי המוצרים</h2><?php endif; ?><?php foreach ($p['lines'] as $line): ?><h3><?= portal_h($line['name']) ?></h3><p><?= portal_h($line['spec']) ?> <a href="<?= portal_h(substr($line['source'], 0, 1) === '/' ? 'https://i-feel.co.il' . $line['source'] : $line['source']) ?>">מידע נוסף</a></p><?php endforeach; ?>
      <p><strong>לאישור:</strong> שלחו אישור ל־<a href="mailto:arik@i-feel.co.il">arik@i-feel.co.il</a> וציינו את מספר ההצעה <?= portal_h($q['number']) ?>. אין לבצע עבודה או חיוב על סמך שליחת ההצעה בלבד.</p>
      <p>I FEEL · 03-508-9553 · i-feel.co.il</p>
    </article>
    <?php return (string) ob_get_clean();
}

function portal_render_upgrade_quotes(array $user, ?array $flash): void
{
    echo '<section class="upgrade-workspace">';
    try { portal_upgrade_render_content($user, $flash); }
    finally { echo '</section>'; }
}

function portal_upgrade_render_content(array $user, ?array $flash): void
{
    portal_render_flash($flash);
    if (!portal_upgrade_actor_allowed($user)) { throw new RuntimeException('נדרשת כניסה של טכנאי מצוות המתקינים או מנהל השירות.'); }
    echo '<h1>הצעות שדרוג לבית הקיים</h1><p>בחירת דייר ושדרוג, תצוגת ההצעה ושליחת PDF לאישור הדייר.</p>';
    $quoteId = is_string($_GET['quote'] ?? null) ? $_GET['quote'] : '';
    if ($quoteId !== '') {
        $q = portal_upgrade_load($quoteId, $user);
        echo '<p><a href="' . portal_h(portal_url(['tab' => 'quotes'])) . '">חזרה להצעות</a></p>';
        echo '<p>דייר: ' . portal_h($q['resident']['email']) . ' · סה״כ כולל מע״מ: ' . portal_h(portal_upgrade_money($q['pricing']['total_cents'])) . '</p>';
        echo '<p>עותקים: אריק והטכנאי השולח בלבד. הדייר מתבקש לאשר את ההצעה.</p>';
        if (isset($q['send_started_at'])) {
            $labels = ['pending' => 'ממתין', 'attempting' => 'ניסיון שליחה — דורש בירור', 'accepted_by_transport' => 'הועבר למערכת הדואר', 'failed' => 'נכשל', 'unknown' => 'תוצאת שליחה אינה ידועה — דורש בירור'];
            foreach ($q['deliveries'] as $email => $status) { echo '<p>' . portal_h($email) . ': ' . portal_h($labels[$status] ?? $status) . '</p>'; }
            echo '<p>קבלת ההודעה במערכת הדואר אינה אישור מסירה לתיבת הנמען. ניסיון חוזר חסום כדי למנוע כפל שליחה.</p>';
        } elseif (portal_upgrade_can_send($user)) { ?>
          <form method="post"><?php portal_upgrade_form_fields('upgrade_send'); ?><input type="hidden" name="quote_id" value="<?= portal_h($q['id']) ?>"><label><input type="checkbox" name="approve" value="yes" required> בדקתי את הדייר, תכולת ההצעה והמחיר. שלח PDF לדייר ועותק לאריק ולטכנאי השולח.</label><button class="button button--primary" type="submit">שלח</button></form>
        <?php } else { echo '<p>ההצעה נשמרה. השליחה זמינה רק לטכנאי מורשה או למנהל השירות כשהמערכת מוכנה.</p>'; }
        echo portal_upgrade_document($q); return;
    }
    $recent = [];
    foreach (glob(portal_upgrade_root() . DIRECTORY_SEPARATOR . '*.json') ?: [] as $path) {
        $q = portal_json_read($path); if (portal_upgrade_can_view($q, $user)) { $recent[] = $q; }
    }
    usort($recent, static function ($a, $b) { return strcmp($b['created_at'], $a['created_at']); });
    if ($recent !== []) { echo '<details><summary>הצעות שמורות</summary><ul>'; foreach (array_slice($recent, 0, 50) as $q) { echo '<li><a href="' . portal_h(portal_url(['tab' => 'quotes', 'quote' => $q['id']])) . '">' . portal_h($q['number'] . ' — ' . $q['resident']['name']) . '</a></li>'; } echo '</ul></details>'; }
    $projects = portal_handover_projects();
    $projectId = is_string($_GET['project'] ?? null) ? $_GET['project'] : '';
    ?>
    <form method="get"><input type="hidden" name="tab" value="quotes"><label>פרויקט<select name="project" required><option value="">בחר פרויקט</option><?php foreach ($projects as $id => $p): ?><option value="<?= portal_h($id) ?>" <?= $id === $projectId ? 'selected' : '' ?>><?= portal_h($p['title']) ?></option><?php endforeach; ?></select></label><button class="button" type="submit">הצג לקוחות</button></form>
    <?php if ($projectId === '') { return; }
    $residents = portal_handover_residents($projectId);
    $_SESSION['upgrade_submission'] = bin2hex(random_bytes(24));
    $canSend = portal_upgrade_can_send($user); ?>
    <script defer src="<?= portal_h(portal_base_path()) ?>upgrade-quotes.js"></script>
    <form method="post" class="upgrade-builder">
      <?php portal_upgrade_form_fields('upgrade_create'); ?><input type="hidden" name="submission_token" value="<?= portal_h($_SESSION['upgrade_submission']) ?>"><input type="hidden" name="project" value="<?= portal_h($projectId) ?>">
      <h2>1. בחירת לקוח</h2><label>לקוח ממאנדיי<select name="resident" required><option value="">בחר לקוח</option><?php foreach ($residents as $r): ?><option value="<?= portal_h($r['item_id']) ?>" data-email="<?= portal_h($r['email']) ?>"><?= portal_h($r['name'] . ' — דירה ' . $r['apartment'] . ' — ' . ($r['email'] ?: 'חסר דוא״ל')) ?></option><?php endforeach; ?></select></label>
      <h2>2. בחירת ציוד</h2><p>מחירי ציוד לפני מע״מ. התקנה ותכנות בשורות עבודה נפרדות.</p><div class="upgrade-grid">
      <?php foreach (portal_upgrade_catalog() as $id => $item): ?><label class="upgrade-card"><img src="<?= portal_h($item['image']) ?>" alt="<?= portal_h($item['name']) ?>" width="150" height="150"><strong><?= portal_h($item['name']) ?></strong><span><?= portal_upgrade_money($item['cents']) ?> לפני מע״מ</span><span><?= portal_h($item['description']) ?></span><span>כמות</span><input type="number" data-unit-cents="<?= (int) $item['cents'] ?>" name="quantity[<?= portal_h($id) ?>]" min="0" max="30" step="1" value="0" required></label><?php endforeach; ?></div>
      <p>מפסק בודד, החלפת קונטרולר, מסלול שירות חודשי ומוצרים נוספים יתווספו לבחירה לאחר אישור דגם ומחיר. אין שימוש במחירוני פרויקטים אחרים.</p>
      <h2>3. הנחיות ושעות עבודה</h2>
      <label>סוג השדרוג<select name="work_type" required><option value="">בחרו שדרוג</option><option value="scene_only">שינוי תרחישים</option><option value="ac_ir">שליטה במזגן</option><option value="glass_socket">שקע זכוכית</option><option value="general">אחר / כמה שדרוגים</option></select></label>
      <label>העבודה המבוקשת ללקוח<textarea name="scope" maxlength="2000" required placeholder="למשל: החלפת מפסק GP9 בסלון והגדרת תרחישי יציאה ולילה לפי הנחיית אריק"></textarea></label>
      <label>שעות עבודה<input type="number" name="hours" min="0" max="16" step="1" value="1" required></label>
      <label>תעריף<select name="labor_mode"><option value="standard">598 ₪ לשעה ראשונה, 398 ₪ לכל שעה נוספת</option><option value="contract_scenes">תרחישים בלבד בהסכם שירות — 250 ₪ לשעה</option></select></label>
      <label><input type="checkbox" name="contract_verified" value="yes"> בדקתי שקיים הסכם שירות תקף (נדרש לתעריף הסכם)</label>
      <label><input type="checkbox" name="compatible" value="yes" required> נבדקה התאמה לתשתית קיימת. העבודה אינה כוללת KNX או תשתית חדשה.</label>
      <div class="field--full" aria-live="polite" data-upgrade-review></div>
      <input type="hidden" name="reviewed_email"><input type="hidden" name="reviewed_total">
      <?php if ($canSend): ?><button type="submit" name="intent" value="send" class="button button--primary" data-upgrade-send disabled>שלח</button><?php endif; ?>
      <button type="submit" name="intent" value="preview" class="button">הצעה מלאה לתצוגה מקדימה</button>
    </form>
    <?php
}
