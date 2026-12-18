<?php
declare(strict_types=1);
require_once __DIR__ . '/_upgrade_catalog.php';
require_once __DIR__ . '/_upgrade_pdf.php';
require_once __DIR__ . '/_upgrade_workflow.php';
require_once __DIR__ . '/_upgrade_ui.php';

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
    if ($email === '' || in_array($email, [IFEEL_UPGRADE_NEVER_COPY, 'tech@i-feel.co.il', 'myhome@i-feel.co.il', 'office@i-feel.co.il', 'support@i-feel.co.il'], true)) {
        return false;
    }
    if (portal_upgrade_is_arik($user)) {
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
    if (!portal_upgrade_is_arik($user)) { return false; }
    $override = getenv('IFEEL_UPGRADE_PDF_SEND_ENABLED');
    if ($override !== false && $override !== '') { return $override === '1'; }
    return portal_upgrade_runtime_ready();
}

function portal_upgrade_recipients(string $resident, string $sender): array
{
    $resident = strtolower(trim($resident));
    if (!filter_var($resident, FILTER_VALIDATE_EMAIL) || substr($resident, -strlen('@i-feel.co.il')) === '@i-feel.co.il') {
        throw new RuntimeException('נדרשת כתובת דוא״ל חיצונית תקינה של הדייר כפי שרשומה במאנדיי.');
    }
    return [$resident, IFEEL_UPGRADE_ARIK];
}

function portal_upgrade_can_view(array $quote, array $user): bool
{
    $email = portal_upgrade_email($user);
    return $email !== '' && (portal_upgrade_is_arik($user) || $email === ($quote['created_by'] ?? ''));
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

function portal_upgrade_send(string $id, array $user, ?callable $mailer = null, ?callable $residentLoader = null, ?callable $renderer = null, ?callable $teamLoader = null, string $revision = ''): array
{
    if (!portal_upgrade_can_send($user, $teamLoader)) { throw new RuntimeException('רק אריק יכול לשלוח, כשהשליחה מופעלת.'); }
    $sender = portal_upgrade_email($user);
    $path = portal_upgrade_file($id);
    $lock = fopen($path . '.lock', 'c');
    if ($lock === false || !flock($lock, LOCK_EX)) { throw new RuntimeException('ההצעה בטיפול. נסה שוב מאוחר יותר.'); }
    try {
        $q = portal_upgrade_load($id, $user);
        if (($q['send_started_at'] ?? '') !== '') { throw new RuntimeException('כבר בוצע ניסיון שליחה. בדוק את הסטטוס לפני שליחה נוספת.'); }
        if (($q['workflow'] ?? '') !== 'arik_v1' || ($q['status'] ?? '') !== 'priced_for_review' || empty($q['pricing_by']) || !isset($q['commission_lines'])) { throw new RuntimeException('נדרשת הצעה חדשה שתומחרה ונבדקה בידי אריק.'); }
        if (!hash_equals((string) ($q['pricing_revision'] ?? ''), $revision) || $revision === '') { throw new RuntimeException('ההצעה השתנתה מאז שנבדקה. רעננו ובדקו שוב.'); }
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
        $q['sent_by'] = portal_upgrade_email($user);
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

function portal_upgrade_handle_post(array $user): void
{
    portal_verify_csrf();
    if (!portal_upgrade_actor_allowed($user)) { throw new RuntimeException('נדרשת כניסה של טכנאי מצוות המתקינים או של אריק.'); }
    $action = portal_post('action', 60);
    if ($action === 'upgrade_self_test') {
        if (!portal_upgrade_can_send($user)) { throw new RuntimeException('בדיקת הדואר זמינה לאריק בלבד כשהמנוע פעיל.'); }
        if (time() - (int) ($_SESSION['upgrade_last_self_test'] ?? 0) < 300) { throw new RuntimeException('בדיקה נשלחה לאחרונה. המתן חמש דקות.'); }
        $q = ['id' => bin2hex(random_bytes(16)), 'number' => 'TEST-' . gmdate('Ymd-His'), 'created_at' => gmdate('c'),
            'resident' => ['name' => 'לקוח לדוגמה — בדיקה פנימית בלבד', 'project_title' => 'דירת דוגמה', 'apartment' => '1'],
            'scope' => 'בדיקת הפקת הצעה משולבת: ציוד, תמונות ומחירים. אין לקוח אמיתי ואין הזמנה.',
            'pricing' => portal_upgrade_calculate(['gp9' => 1, 'glass2' => 1, 'socket1' => 1, 'sensibo' => 1], '1', 'standard', false)];
        $attachment = portal_upgrade_create_pdf($q);
        $_SESSION['upgrade_last_self_test'] = time();
        $accepted = portal_send_mail_with_attachments(IFEEL_UPGRADE_ARIK, 'I FEEL — בדיקת הצעה פנימית ' . $q['number'],
            'מצורפת הצעת בדיקה ללא לקוח אמיתי. בפורטל: בחר לקוח, בחר ציוד ותמחור, בדוק את ההצעה ושלח; עותק זהה יגיע גם אליך.', [$attachment]);
        portal_audit('upgrade_self_test', ['pdf_sha256' => $attachment['sha256'], 'transport_accepted' => $accepted]);
        portal_flash_set($accepted ? 'success' : 'error', $accepted ? 'הצעת בדיקה הועברה לדואר של אריק. יש לוודא שהתקבלה בתיבה.' : 'מערכת הדואר לא אישרה את שליחת הבדיקה.');
        portal_redirect(['tab' => 'quotes']);
    }
    if ($action !== 'upgrade_create') {
        if (!portal_upgrade_is_arik($user)) { throw new RuntimeException('רק אריק מוסמך לפעולה זו.'); }
        $id = portal_post('quote_id', 32);
        if ($action === 'upgrade_send') {
            if (portal_post('approve', 10) !== 'yes') { throw new RuntimeException('יש לבדוק את ההצעה והנמען.'); }
            portal_upgrade_send($id, $user, null, null, null, null, portal_post('pricing_revision', 32));
        } elseif ($action === 'upgrade_price') {
            $quantities = $_POST['quantity'] ?? [];
            if (!is_array($quantities) || isset($quantities['frame'])) { throw new RuntimeException('בחירת ציוד אינה תקינה.'); }
            if ((int) portal_post('frame_quantity', 2) > 0 && portal_post('frame_confirm', 10) !== 'yes') { throw new RuntimeException('יש לאשר שהמסגרת הנפרדת אינה כלולה בשקע שכבר תומחר.'); }
            if ((int) ($quantities['alarm_basic'] ?? 0) > 0 && portal_post('alarm_confirm', 10) !== 'yes') {
                throw new RuntimeException('יש לאשר שתיאור ההצעה מפרט את דגם הרכזת, הרכיבים וההחרגות של האזעקה.');
            }
            $discount = portal_post('discount', 3);
            if (!preg_match('/^[0-9]{1,3}$/D', $discount)) { throw new RuntimeException('הנחה אינה תקינה.'); }
            $scope = portal_post('scope', 2000);
            if ($scope === '' || portal_post('compatible', 10) !== 'yes') { throw new RuntimeException('נדרשים תיאור להצעה ואימות התאמה.'); }
            portal_upgrade_manage($id, $user, $action, [
                'pricing' => portal_upgrade_calculate($quantities, portal_post('hours', 2), 'standard', false, portal_post('frame_quantity', 2), portal_upgrade_enter_amount(portal_post('frame_unit', 12)), (int) $discount, portal_post('scene_buttons', 2000), portal_post('scene_switches', 2000), (portal_post('controller_hours', 2) ?: '0'), portal_post('controller_contract_verified', 10) === 'yes', portal_post('remote_programming', 10) === 'yes'),
                'scope' => $scope,
                'baseline' => portal_post('baseline', 400),
            ]);
        } else {
            portal_upgrade_manage($id, $user, $action, ['reference' => portal_post('evidence', 400)]);
        }
        portal_redirect(['tab' => 'quotes', 'quote' => $id]);
    }
    $token = portal_post('submission_token', 64);
    if (!isset($_SESSION['upgrade_submission']) || !hash_equals($_SESSION['upgrade_submission'], $token)) {
        throw new RuntimeException('הטופס כבר נשמר או פג תוקפו. יש לרענן.');
    }
    $resident = portal_handover_resident(portal_post('project', 128), portal_post('resident', 20), true);
    $requested = $_POST['requested'] ?? [];
    $requestKinds = array_keys(portal_upgrade_request_kinds());
    if (!is_array($requested) || $requested === [] || count($requested) > count($requestKinds)) { throw new RuntimeException('יש לסמן את השדרוג המבוקש.'); }
    foreach ($requested as $kind) {
        if (!is_string($kind) || !in_array($kind, $requestKinds, true)) { throw new RuntimeException('סוג בקשה אינו תקין.'); }
    }
    $scope = portal_post('scope', 2000);
    if ($scope === '') { throw new InvalidArgumentException('יש לציין מה הדייר ביקש ולתאר את המצב הקיים.'); }
    $id = bin2hex(random_bytes(16));
    $q = ['id' => $id, 'number' => 'V03-' . date('Ymd') . '-' . strtoupper(substr($id, 0, 8)), 'created_at' => gmdate('c'),
        'created_by' => portal_upgrade_email($user), 'resident' => $resident, 'requested' => array_values(array_unique($requested)),
        'request_notes' => $scope, 'workflow' => 'arik_v1', 'status' => 'internal_request'];
    portal_json_write(portal_upgrade_file($id), $q);
    unset($_SESSION['upgrade_submission']);
    portal_audit('upgrade_request_created', ['quote_id' => $id, 'actor' => $q['created_by']]);
    portal_redirect(['tab' => 'quotes', 'quote' => $id]);
}

function portal_upgrade_document(array $q, bool $email = false): string
{
    $p = $q['pricing']; $r = $q['resident'];
    $remoteOnly = ($p['scene_lines'][0]['basis'] ?? '') === 'remote_intervention';
    $asset = static function (string $path) use ($email): string { return ($email && substr($path, 0, 1) === '/' ? 'https://i-feel.co.il' : '') . $path; };
    ob_start(); ?>
    <article class="upgrade-document" dir="rtl" style="font-family:Arial,sans-serif;color:#183c43;background:#fff;max-width:900px;margin:auto;line-height:1.7;padding:24px">
      <img src="<?= portal_h($asset('/assets/ifeel-logo.png')) ?>" alt="I FEEL" width="120">
      <h1><?= $remoteOnly ? 'תכנות מרחוק' : 'שדרוג חכם לבית הקיים' ?></h1>
      <p><?= portal_h($r['name']) ?> · <?= portal_h($r['project_title']) ?> · דירה <?= portal_h($r['apartment']) ?><br>הצעה <?= portal_h($q['number']) ?> · <?= portal_h(substr($q['created_at'], 0, 10)) ?></p>
      <?php if (!$remoteOnly): ?><img src="<?= portal_h($asset('/gp9/assets/gp9-interior-wall.jpg')) ?>" alt="בית חכם — תמונת אווירה להמחשה" width="600" style="max-width:100%;height:auto"><?php endif; ?>
      <h2>סה״כ: <?= portal_upgrade_money($p['total_cents']) ?> כולל מע״מ</h2>
      <p>מחירון <?= portal_upgrade_money($p['list_cents'] ?? $p['net_cents']) ?> לפני מע״מ · הנחה <?= (int) $p['discount_percent'] ?>% · חיסכון <?= portal_upgrade_money(($p['list_cents'] ?? $p['net_cents']) - $p['net_cents']) ?></p>
      <h2>תוכן העניינים</h2><ol><li>אודות I FEEL</li><?php if ($p['lines'] !== []): ?><li>הציוד הנבחר ותיאור המוצרים</li><?php endif; ?><li>העבודה המבוקשת והתמחור</li><li>סיכום מסחרי ותנאים</li><?php if ($p['lines'] !== []): ?><li>מפרטי המוצרים</li><?php endif; ?></ol>
      <h2>אודות I FEEL</h2><p>I FEEL מתמחה בתכנון, התקנה ותחזוקה של מערכות בית חכם ובקרת מבנה. הצעה זו מיועדת לדיירי יזמים ולבתים קיימים, לשיפור השליטה בתאורה, במיזוג ובתרחישי הבית באמצעות תשתית מתאימה קיימת.</p>
      <?php if ($p['lines'] !== []): ?><h2>הציוד הנבחר</h2><?php endif; ?>
      <?php foreach ($p['lines'] as $line): ?>
        <section><h3><?= portal_h($line['name']) ?></h3><img src="<?= portal_h($asset($line['image'])) ?>" alt="<?= portal_h($line['name']) ?>" width="220" style="max-width:100%;height:auto"><p><?= portal_h($line['description']) ?></p><p><?= portal_h($line['model']) ?> · כמות <?= $line['quantity'] ?> · לאחר הנחה: <?= portal_upgrade_money($line['total_cents']) ?> לפני מע״מ</p></section>
      <?php endforeach; ?>
      <h2>העבודה המבוקשת והתמחור</h2><p><?= nl2br(portal_h($q['scope'])) ?></p>
      <table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr><th>פריט / דגם</th><th>כמות</th><th>מחירון ליחידה</th><th>הנחה</th><th>מחיר יחידה לאחר הנחה</th><th>סכום שורה</th></tr></thead><tbody>
      <?php foreach ($p['lines'] as $line): ?><tr><td><?= portal_h($line['name'] . ' / ' . $line['model']) ?></td><td><?= $line['quantity'] ?></td><td><?= portal_upgrade_money($line['cents']) ?></td><td><?= (int) $p['discount_percent'] ?>%</td><td><?= portal_upgrade_money($line['unit_net_cents'] ?? $line['cents']) ?></td><td><?= portal_upgrade_money($line['total_cents']) ?></td></tr><?php endforeach; ?>
      <?php foreach (($p['scene_lines'] ?? []) as $line): ?><tr><td><?= portal_h($line['basis'] === 'remote_intervention' ? 'תכנות מרחוק — התערבות אחת' : ($line['basis'] === 'controller_hour' ? 'שעת תכנות תרחיש בקונטרולר' . (!empty($line['contract_verified']) ? ' — הסכם שירות' : '') : (($line['basis'] === 'button' ? 'תכנות לחצן: ' : 'תכנות מפסק שלם: ') . $line['location']))) ?></td><td><?= (int) $line['quantity'] ?></td><td><?= portal_upgrade_money($line['unit_list_cents']) ?></td><td><?= (int) $p['discount_percent'] ?>%</td><td><?= portal_upgrade_money($line['unit_net_cents']) ?></td><td><?= portal_upgrade_money($line['total_cents']) ?></td></tr><?php endforeach; ?>
      <?php if ($p['hours'] > 0 && $p['discount_percent'] > 0): ?><tr><td>עבודה לפי הפירוט (<?= (int) $p['hours'] ?> שעות)</td><td>1</td><td><?= portal_upgrade_money($p['labor_list_cents']) ?></td><td><?= (int) $p['discount_percent'] ?>%</td><td><?= portal_upgrade_money($p['labor_cents']) ?></td><td><?= portal_upgrade_money($p['labor_cents']) ?></td></tr>
      <?php elseif ($p['hours'] > 0 && $p['mode'] === 'standard'): ?><tr><td>שעת עבודה ראשונה — התקנה ותכנות</td><td>1</td><td>598.00 ₪</td><td>0%</td><td>598.00 ₪</td><td>598.00 ₪</td></tr>
        <?php if ($p['hours'] > 1): ?><tr><td>שעות עבודה נוספות</td><td><?= $p['hours'] - 1 ?></td><td>398.00 ₪</td><td>0%</td><td>398.00 ₪</td><td><?= portal_upgrade_money(($p['hours'] - 1) * 39800) ?></td></tr><?php endif; ?>
      <?php elseif ($p['hours'] > 0): ?><tr><td>תכנות תרחישים בהסכם שירות תקף</td><td><?= $p['hours'] ?></td><td>250.00 ₪</td><td>0%</td><td>250.00 ₪</td><td><?= portal_upgrade_money($p['labor_cents']) ?></td></tr><?php endif; ?>
      </tbody></table>
      <?php if ($p['hours'] === 0 && empty($p['scene_lines'])): ?><p>הצעה לאספקת הציוד בלבד. התקנה ותכנות אינם כלולים.</p><?php endif; ?>
      <h2>סיכום מסחרי ותנאים</h2><p>סך מחירון: <?= portal_upgrade_money($p['list_cents'] ?? $p['net_cents']) ?><br>הנחה: <?= portal_upgrade_money(($p['list_cents'] ?? $p['net_cents']) - $p['net_cents']) ?><br>לאחר הנחה ולפני מע״מ: <?= portal_upgrade_money($p['net_cents']) ?><br>מע״מ <?= $p['vat_percent'] ?>%: <?= portal_upgrade_money($p['vat_cents']) ?><br><strong>לתשלום: <?= portal_upgrade_money($p['total_cents']) ?></strong></p>
      <?php if ($remoteOnly): ?><p>ההצעה כוללת התערבות תכנות אחת מרחוק, לפי התכולה המפורטת לעיל. היא אינה כוללת ביקור טכנאי, ציוד, התקנה או שירותי תכנות נוספים. השירות יתואם לאחר אישור ההצעה ותיעוד התשלום בידי אריק.</p>
      <?php else: ?><p>אחריות: שנה. אספקה ועבודה בתיאום לאחר אישור ההצעה ותיעוד אישור התשלום על ידי אריק. ההצעה כוללת רק את הציוד ואת שעות העבודה המפורטים; כל תוספת דורשת אישור נפרד. דגמים וגימורים סופיים ייקבעו בהזמנה לפי ההתאמה הטכנית. עבודות חשמל יבוצעו בידי בעל רישיון מתאים.</p>
      <p>השדרוג מבוסס על תשתית קיימת מתאימה; אינו כולל KNX, חציבה, השחלות, שינוי לוח או תשתית חדשה. תמונות המוצרים להמחשה של הדגמים או הגימורים המתוארים.</p><?php endif; ?>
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

