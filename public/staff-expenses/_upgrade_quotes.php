<?php
declare(strict_types=1);
require_once __DIR__ . '/_upgrade_catalog.php';

function portal_upgrade_email(array $user): string
{
    return portal_normalize_company_email((string) ($user['email'] ?? '')) ?? '';
}

function portal_upgrade_can_send(array $user): bool
{
    // Oren explicitly authorized Arik on 2026-12-04. Admin role alone grants no authority.
    return in_array(portal_upgrade_email($user), ['oren@i-feel.co.il', 'support@i-feel.co.il', 'arik@i-feel.co.il'], true);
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

function portal_upgrade_send(string $id, array $user, ?callable $mailer = null, ?callable $residentLoader = null): array
{
    if (!portal_upgrade_can_send($user)) { throw new RuntimeException('רק אורן או אריק רשאים לאשר ולשלוח.'); }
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
        // Reserve before mail: concurrent clicks or ambiguous transport failures never auto-resend.
        $q['approved_by'] = portal_upgrade_email($user); $q['approved_at'] = gmdate('c');
        $q['send_started_at'] = gmdate('c'); $q['deliveries'] = [];
        foreach (array_unique([$r['email'], 'support@i-feel.co.il', 'arik@i-feel.co.il']) as $email) {
            $q['deliveries'][$email] = 'pending';
        }
        $q['status'] = 'sending'; portal_json_write($path, $q);
        $html = portal_upgrade_document($q, true);
        $mailer = $mailer ?? 'portal_send_mail_with_attachments';
        foreach (array_keys($q['deliveries']) as $email) {
            $q['deliveries'][$email] = 'attempting'; portal_json_write($path, $q);
            try {
                $accepted = $mailer($email, 'I FEEL — הצעת שדרוג ' . $q['number'], 'הצעת השדרוג המלאה, התמונות והמפרטים נמצאים בגוף הודעה זו. סה״כ כולל מע״מ: ' . portal_upgrade_money($q['pricing']['total_cents']), [], $html);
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
    if (portal_upgrade_email($user) === '') { throw new RuntimeException('נדרשת כניסה עם דוא״ל חברה מאומת.'); }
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
    $scope = portal_post('scope', 2000);
    if ($scope === '') { throw new InvalidArgumentException('יש לציין את הנחיית אריק או הטכנאי והעבודה המבוקשת.'); }
    $id = bin2hex(random_bytes(16));
    $q = ['id' => $id, 'number' => 'V03-' . date('Ymd') . '-' . strtoupper(substr($id, 0, 8)), 'created_at' => gmdate('c'), 'created_by' => portal_upgrade_email($user), 'resident' => $resident, 'pricing' => $pricing, 'scope' => $scope, 'status' => 'awaiting_manager_approval', 'compatible_confirmed' => true];
    portal_json_write(portal_upgrade_file($id), $q); unset($_SESSION['upgrade_submission']);
    portal_audit('upgrade_quote_created', ['quote_id' => $id]);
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
      <h2>הציוד הנבחר</h2>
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
      <h2>מפרטי המוצרים</h2><?php foreach ($p['lines'] as $line): ?><h3><?= portal_h($line['name']) ?></h3><p><?= portal_h($line['spec']) ?> <a href="<?= portal_h(substr($line['source'], 0, 1) === '/' ? 'https://i-feel.co.il' . $line['source'] : $line['source']) ?>">מידע נוסף</a></p><?php endforeach; ?>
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
    if (portal_upgrade_email($user) === '') { throw new RuntimeException('נדרשת כניסה באמצעות דוא״ל חברה.'); }
    echo '<h1>הצעות שדרוג לבית הקיים</h1><p>בחירת לקוח ← ציוד ושעות עבודה ← תצוגה מקדימה ← אישור ושליחה ללקוח ולאריק.</p>';
    $quoteId = is_string($_GET['quote'] ?? null) ? $_GET['quote'] : '';
    if ($quoteId !== '') {
        $q = portal_upgrade_load($quoteId, $user);
        echo '<p><a href="' . portal_h(portal_url(['tab' => 'quotes'])) . '">חזרה להצעות</a></p>';
        echo '<p>נמען: ' . portal_h($q['resident']['email']) . ' · עותק לאריק: support@i-feel.co.il, arik@i-feel.co.il</p>';
        if (isset($q['send_started_at'])) {
            $labels = ['pending' => 'ממתין', 'attempting' => 'ניסיון שליחה — דורש בירור', 'accepted_by_transport' => 'הועבר למערכת הדואר', 'failed' => 'נכשל', 'unknown' => 'תוצאת שליחה אינה ידועה — דורש בירור'];
            foreach ($q['deliveries'] as $email => $status) { echo '<p>' . portal_h($email) . ': ' . portal_h($labels[$status] ?? $status) . '</p>'; }
            echo '<p>קבלת ההודעה במערכת הדואר אינה אישור מסירה לתיבת הנמען. ניסיון חוזר חסום כדי למנוע כפל שליחה.</p>';
        } elseif (portal_upgrade_can_send($user)) { ?>
          <form method="post"><?php portal_upgrade_form_fields('upgrade_send'); ?><input type="hidden" name="quote_id" value="<?= portal_h($q['id']) ?>"><label><input type="checkbox" name="approve" value="yes" required> בדקתי ומאשר את הלקוח, הציוד, התמונות, שעות העבודה והמחיר. שלח את ההצעה ללקוח ולאריק.</label><button class="button button--primary" type="submit">אישור ושליחה</button></form>
        <?php } else { echo '<p>ההצעה מוכנה לעיון אורן או אריק. אחד מהם יאשר וישלח מהפורטל.</p>'; }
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
    $_SESSION['upgrade_submission'] = bin2hex(random_bytes(24)); ?>
    <form method="post" class="upgrade-builder">
      <?php portal_upgrade_form_fields('upgrade_create'); ?><input type="hidden" name="submission_token" value="<?= portal_h($_SESSION['upgrade_submission']) ?>"><input type="hidden" name="project" value="<?= portal_h($projectId) ?>">
      <h2>1. בחירת לקוח</h2><label>לקוח ממאנדיי<select name="resident" required><option value="">בחר לקוח</option><?php foreach ($residents as $r): ?><option value="<?= portal_h($r['item_id']) ?>"><?= portal_h($r['name'] . ' — דירה ' . $r['apartment'] . ' — ' . ($r['email'] ?: 'חסר דוא״ל')) ?></option><?php endforeach; ?></select></label>
      <h2>2. בחירת ציוד</h2><p>מחירי ציוד לפני מע״מ. התקנה ותכנות בשורות עבודה נפרדות.</p><div class="upgrade-grid">
      <?php foreach (portal_upgrade_catalog() as $id => $item): ?><label class="upgrade-card"><img src="<?= portal_h($item['image']) ?>" alt="<?= portal_h($item['name']) ?>" width="150" height="150"><strong><?= portal_h($item['name']) ?></strong><span><?= portal_upgrade_money($item['cents']) ?> לפני מע״מ</span><span><?= portal_h($item['description']) ?></span><span>כמות</span><input type="number" name="quantity[<?= portal_h($id) ?>]" min="0" max="30" step="1" value="0" required></label><?php endforeach; ?></div>
      <p>מפסק בודד, החלפת קונטרולר, מסלול שירות חודשי ומוצרים נוספים יתווספו לבחירה לאחר אישור דגם ומחיר. אין שימוש במחירוני פרויקטים אחרים.</p>
      <h2>3. הנחיות ושעות עבודה</h2><label>העבודה המבוקשת ללקוח<textarea name="scope" maxlength="2000" required placeholder="למשל: החלפת מפסק GP9 בסלון והגדרת תרחישי יציאה ולילה לפי הנחיית אריק"></textarea></label>
      <label>שעות עבודה<input type="number" name="hours" min="0" max="16" step="1" value="1" required></label>
      <label>תעריף<select name="labor_mode"><option value="standard">598 ₪ לשעה ראשונה, 398 ₪ לכל שעה נוספת</option><option value="contract_scenes">תרחישים בלבד בהסכם שירות — 250 ₪ לשעה</option></select></label>
      <label><input type="checkbox" name="contract_verified" value="yes"> בדקתי שקיים הסכם שירות תקף (נדרש לתעריף הסכם)</label>
      <label><input type="checkbox" name="compatible" value="yes" required> נבדקה התאמה לתשתית קיימת. העבודה אינה כוללת KNX או תשתית חדשה.</label>
      <button type="submit" class="button button--primary">הכן הצעה מלאה לתצוגה מקדימה</button>
    </form>
    <?php
}
