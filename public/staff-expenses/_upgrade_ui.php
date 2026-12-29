<?php
declare(strict_types=1);

function portal_upgrade_request_kinds(): array
{
    return ['scene' => 'שינוי תרחיש מעבר להגדרת הקבלן', 'controller' => 'שינוי תרחיש בקונטרולר', 'remote' => 'תכנות מרחוק — התערבות אחת', 'alarm' => 'מערכת אזעקה אלחוטית בסיסית', 'ac' => 'שליטה במזגן (למשל Sensibo)', 'socket' => 'הוספת שקע זכוכית', 'frame' => 'הוספת מסגרת זכוכית נפרדת', 'other' => 'שדרוג אחר'];
}

function portal_upgrade_status(array $q): string
{
    return [
        'internal_request' => 'הועבר לטיפול אריק', 'priced_for_review' => 'ממתין לשליחת אריק',
        'sending' => 'ניסיון שליחה — בבדיקה', 'submitted_to_mail' => 'ממתין לאישור הדייר',
        'delivery_review_required' => 'תוצאת שליחה דורשת בירור', 'customer_approved' => 'הדייר אישר; ממתין לאימות תשלום',
        'payment_confirmed' => 'אריק אישר תשלום; אפשר לתאם ביצוע',
    ][$q['status'] ?? ''] ?? 'רשומה ישנה — ללא ביצוע דרך הפורטל';
}

function portal_upgrade_manager_form(string $action, array $q, string $label): void
{
    echo '<form method="post">';
    portal_upgrade_form_fields($action);
    echo '<input type="hidden" name="quote_id" value="' . portal_h($q['id']) . '">';
    if ($action === 'upgrade_send') {
        echo '<input type="hidden" name="pricing_revision" value="' . portal_h($q['pricing_revision']) . '">';
        echo '<label><input type="checkbox" name="approve" value="yes" required> בדקתי את כתובת הדייר ואת המחיר המוצג.</label>';
    } else {
        echo '<label>אסמכתה פנימית (ללא פרטי כרטיס או חשבון בנק)<input name="evidence" type="text" maxlength="200" required></label>';
    }
    echo '<button type="submit" class="button button--primary">' . portal_h($label) . '</button></form>';
}

function portal_upgrade_render_content(array $user, ?array $flash): void
{
    portal_render_flash($flash);
    if (!portal_upgrade_actor_allowed($user)) { throw new RuntimeException('נדרשת כניסה של טכנאי מצוות המתקינים או של אריק.'); }
    $arik = portal_upgrade_is_arik($user);
    if ($arik && getenv('IFEEL_UPGRADE_PDF_SEND_ENABLED') !== '0') {
        try { portal_upgrade_install_runtime(); }
        catch (Throwable $error) { echo '<p role="alert">מנוע ההצעות אינו מוכן. השליחה חסומה עד להשלמת התקנתו.</p>'; }
    }
    $quoteId = is_string($_GET['quote'] ?? null) ? $_GET['quote'] : '';
    echo '<h1>שדרוגים בבית הלקוח</h1>';
    if ($arik && $quoteId === '' && portal_upgrade_can_send($user)) {
        echo '<form method="post">'; portal_upgrade_form_fields('upgrade_self_test');
        echo '<button class="button" type="submit">שלח הצעת בדיקה לעצמי בלבד</button></form>';
    }
    if ($quoteId !== '') {
        $q = portal_upgrade_load($quoteId, $user);
        echo '<p><a href="' . portal_h(portal_url(['tab' => 'quotes'])) . '">חזרה לבקשות</a></p>';
        echo '<h2>' . portal_h($q['number'] . ' — ' . $q['resident']['name']) . '</h2><p>' . portal_h(portal_upgrade_status($q)) . '</p>';
        if (($q['workflow'] ?? '') !== 'arik_v1') { return; }
        $status = $q['status'];
        if ($status !== 'payment_confirmed') {
            echo '<p><strong>אין לבצע את השדרוג לפני שאריק מאשר שהתשלום התקבל.</strong></p>';
        } else {
            $isPilot = ($q['commission']['pilot_tracking_only'] ?? false) === true;
            if ($isPilot) { echo '<p><strong>פיילוט · למעקב ובדיקת סוף החודש, ללא העברה אוטומטית.</strong></p>'; }
            if (!$arik || $isPilot) {
                echo '<p>' . ($isPilot ? 'עמלה מחושבת למעקב: ' : 'העמלה שלי מהשדרוג: ') . (is_array($q['commission'] ?? null)
                    ? portal_h(portal_upgrade_money($q['commission']['cents'])) : 'לא חושבה (תאריך תחולה טרם הוגדר או הבקשה אינה זכאית)') . '</p>';
            }
        }
        echo '<h3>בקשת הטכנאי</h3><ul>';
        foreach ($q['requested'] as $kind) { echo '<li>' . portal_h(portal_upgrade_request_kinds()[$kind] ?? '') . '</li>'; }
        echo '</ul><p>' . nl2br(portal_h($q['request_notes'])) . '</p>';
        if (!$arik) { return; }
        echo '<p>טכנאי: ' . portal_h($q['created_by']) . ' · דוא״ל הדייר ממאנדיי: ' . portal_h($q['resident']['email'] ?: 'חסר') . '</p>';
        if (isset($q['pricing'])) { echo portal_upgrade_document($q); }
        if ($status === 'priced_for_review' && portal_upgrade_can_send($user)) { portal_upgrade_manager_form('upgrade_send', $q, 'שלח הצעה לדייר ועותק לאריק'); }
        if ($status === 'priced_for_review' && !portal_upgrade_can_send($user)) { echo '<p>שליחה חיצונית עדיין כבויה.</p>'; }
        if (isset($q['send_started_at'])) {
            $labels = ['pending' => 'ממתין', 'attempting' => 'ניסיון שליחה — דורש בירור', 'accepted_by_transport' => 'הועבר למערכת הדואר (לא אישור מסירה)', 'failed' => 'נכשל', 'unknown' => 'תוצאה אינה ידועה — דורש בירור'];
            echo '<p>שליחה: ' . portal_h($labels[$q['deliveries'][$q['resident']['email']] ?? ''] ?? 'לא נקבע') . '</p>';
            echo '<p>עותק לאריק: ' . portal_h($labels[$q['deliveries'][IFEEL_UPGRADE_ARIK] ?? ''] ?? 'לא נקבע') . '</p>';
        }
        if (in_array($status, ['submitted_to_mail', 'delivery_review_required'], true) && ($q['deliveries'][$q['resident']['email']] ?? '') === 'accepted_by_transport') {
            portal_upgrade_manager_form('upgrade_customer_approved', $q, 'תעד אישור דייר להצעה');
        }
        if ($status === 'customer_approved') { portal_upgrade_manager_form('upgrade_payment_confirmed', $q, 'אריק: אשר שהתשלום התקבל'); }
        if (!in_array($status, ['internal_request', 'priced_for_review'], true)) { return; }
        $prior = $q['pricing'] ?? []; $selected = array_column($prior['lines'] ?? [], null, 'id');
        $sceneButtons = []; $sceneSwitches = []; $controllerHours = 0; $controllerContractVerified = false; $remoteProgramming = false;
        foreach (($prior['scene_lines'] ?? []) as $line) {
            if ($line['basis'] === 'button') { $sceneButtons[] = $line['location'] . ' | ' . $line['quantity']; }
            elseif ($line['basis'] === 'controller_hour') { $controllerHours = (int) $line['quantity']; $controllerContractVerified = !empty($line['contract_verified']); }
            elseif ($line['basis'] === 'remote_intervention') { $remoteProgramming = true; }
            else { $sceneSwitches[] = $line['location']; }
        }
        ?>
        <form method="post" class="upgrade-builder">
          <?php portal_upgrade_form_fields('upgrade_price'); ?><input type="hidden" name="quote_id" value="<?= portal_h($q['id']) ?>">
          <h2>תמחור פנימי — אריק בלבד</h2>
          <div class="upgrade-grid"><?php foreach (portal_upgrade_catalog() as $id => $item): ?><label class="upgrade-card"><img src="<?= portal_h($item['image']) ?>" alt="<?= portal_h($item['name']) ?>" width="150" height="150"><?= portal_h($item['name']) ?> · <?= portal_upgrade_money($item['cents']) ?> לפני מע״מ <input type="number" name="quantity[<?= portal_h($id) ?>]" min="0" max="30" step="1" value="<?= (int) ($selected[$id]['quantity'] ?? 0) ?>" required></label><?php endforeach; ?></div>
          <label><input type="checkbox" name="alarm_confirm" value="yes"> אם נבחרה אזעקה בסיסית, פירטתי בתיאור ללקוח את הרכזת, הרכיבים וההחרגות.</label>
          <label>מסגרות נפרדות בלבד<input type="number" name="frame_quantity" min="0" max="30" step="1" value="<?= (int) ($selected['frame']['quantity'] ?? 0) ?>" required></label>
          <label>מחיר למסגרת נפרדת בש״ח, לפני מע״מ<input name="frame_unit" inputmode="decimal" value="<?= isset($selected['frame']) ? portal_h(number_format($selected['frame']['cents'] / 100, 2, '.', '')) : '' ?>"></label>
          <label><input type="checkbox" name="frame_confirm" value="yes"> אם צוינה מסגרת נפרדת, בדקתי שהיא אינה כלולה במחיר שקע ואינה מחויבת פעמיים.</label>
          <label>שעות עבודה רגילות (לא בהצעה עם תרחישים)<input type="number" name="hours" min="0" max="16" step="1" value="<?= (int) ($prior['hours'] ?? 0) ?>" required></label>
          <p>שינוי תרחיש מעבר להגדרת הקבלן: 50 ₪ לכל לחצן או 200 ₪ למפסק שלם, לפני מע״מ. המערכת מחשבת את המחיר. יש לבחור שיטה אחת לכל מפסק.</p>
          <label>לחצנים — שורה לכל מפסק בפורמט מזהה | כמות<textarea name="scene_buttons" rows="3" maxlength="2000" placeholder="סלון צפון | 2"><?= portal_h(implode("\n", $sceneButtons)) ?></textarea></label>
          <label>מפסקים שלמים — מזהה פיזי אחד בכל שורה<textarea name="scene_switches" rows="3" maxlength="2000" placeholder="כניסה ראשית"><?= portal_h(implode("\n", $sceneSwitches)) ?></textarea></label>
          <label>שעות תכנות תרחיש בקונטרולר, בנפרד מתכנות לחצנים ומפסקים<input type="number" name="controller_hours" min="0" max="16" step="1" value="<?= $controllerHours ?>"></label>
          <label><input type="checkbox" name="controller_contract_verified" value="yes" <?= $controllerContractVerified ? 'checked' : '' ?>> אימתתי הסכם שירות תקף לדייר (250 ₪ לשעת תכנות בקונטרולר לפני מע״מ; ללא הסכם מאומת 398 ₪).</label>
          <label><input type="checkbox" name="remote_programming" value="yes" <?= $remoteProgramming ? 'checked' : '' ?>> תכנות מרחוק: התערבות אחת ב־250 ₪ לפני מע״מ, בהצעה נפרדת ללא עבודה או ציוד נוספים.</label>
          <label>הנחה להצעה באחוזים<input name="discount" type="number" min="0" max="100" step="1" value="<?= (int) ($prior['discount_percent'] ?? 0) ?>" required></label>
          <label>אסמכתה להגדרת הקבלן (פנימי)<input name="baseline" maxlength="200" value="<?= portal_h($q['baseline_reference'] ?? '') ?>"></label>
          <label>תיאור מאושר שיופיע בהצעה<textarea name="scope" maxlength="2000" required><?= portal_h($q['scope'] ?? '') ?></textarea></label>
          <label><input type="checkbox" name="compatible" value="yes" required> בדקתי התאמה לתשתית הקיימת</label>
          <button type="submit" class="button button--primary">שמור ותן לי לבדוק את ההצעה</button>
        </form>
        <?php return;
    }
    $recent = [];
    foreach (glob(portal_upgrade_root() . DIRECTORY_SEPARATOR . '*.json') ?: [] as $path) {
        $q = portal_json_read($path); if (portal_upgrade_can_view($q, $user)) { $recent[] = $q; }
    }
    usort($recent, static function ($a, $b) { return strcmp($b['created_at'], $a['created_at']); });
    $month = is_string($_GET['month'] ?? null) && preg_match('/^[0-9]{4}-(0[1-9]|1[0-2])$/D', $_GET['month']) ? $_GET['month'] : portal_upgrade_local_month();
    $phase = portal_upgrade_month_phase($month, portal_upgrade_effective_month());
    $ledger = portal_upgrade_ledger($recent, $user, $month, $arik);
    echo '<h2>' . ($arik ? 'סיכום עמלות טכנאים — אריק' : 'העמלות שלי') . '</h2><form method="get"><input type="hidden" name="tab" value="quotes"><label>חודש לדוח<input type="month" name="month" value="' . portal_h($month) . '" required></label><button type="submit" class="button">הצג חודש</button></form>';
    if ($phase === 'pilot' || $ledger['pilot_count'] > 0) {
        echo '<p><strong>פיילוט — מעקב ובדיקת סוף החודש, ללא העברה אוטומטית.</strong></p><p>חודש ' . portal_h($month) . ' · ' . (int) $ledger['pilot_count'] . ' שדרוגים ששולמו ונכללו בפיילוט: ' . portal_h(portal_upgrade_money($ledger['pilot_cents'])) . ' למעקב בלבד.</p>';
    }
    if ($phase === 'standard' || $ledger['cents'] !== $ledger['pilot_cents']) {
        echo '<p><strong>סכום מאושר לחודש ' . portal_h($month) . ': ' . portal_h(portal_upgrade_money($ledger['cents'] - $ledger['pilot_cents'])) . '</strong></p>';
    }
    echo '<p>הסכום מופיע מיד לאחר אישור התשלום של אריק. הפורטל לא מבצע העברות.</p>';
    if ($phase === 'unconfigured') { echo '<p>חודש התחולה טרם הוגדר.</p>'; }
    if ($phase === 'prelaunch' || $ledger['unconfigured'] > 0) { echo '<p>שדרוגים ששולמו לפני תחולת התוכנית או כשלא הוגדר מועד אינם כלולים. אין חישוב למפרע.</p>'; }
    if (!$arik && $ledger['items'] !== []) {
        echo '<ul>'; foreach ($ledger['items'] as $id => $cents) {
            echo '<li><a href="' . portal_h(portal_url(['tab' => 'quotes', 'quote' => $id])) . '">שדרוג ' . portal_h(strtoupper(substr($id, 0, 8))) . '</a> · ' . portal_h(portal_upgrade_money($cents)) . '</li>';
        } echo '</ul>';
    }
    portal_upgrade_render_rate_table();
    echo '<h2>' . ($arik ? 'תור שדרוגים לטיפול אריק' : 'הבקשות שלי') . '</h2><ul>';
    foreach (array_slice($recent, 0, 100) as $q) {
        echo '<li><a href="' . portal_h(portal_url(['tab' => 'quotes', 'quote' => $q['id']])) . '">' . portal_h($q['number'] . ' — ' . $q['resident']['name']) . '</a>: ' . portal_h(portal_upgrade_status($q)) . '</li>';
    }
    echo '</ul>';
    $projects = portal_handover_projects();
    $projectId = is_string($_GET['project'] ?? null) ? $_GET['project'] : '';
    ?>
    <h2><?= $arik ? 'הצעה חדשה — בחירת לקוח' : 'פתח בקשת שדרוג' ?></h2><p><?= $arik ? 'בחר לקוח ותאר את הצורך, ואז בחר ציוד וכמויות להכנת ההצעה.' : 'לא מתמחרים ולא סוגרים מול הדייר, בעל פה או בכתב. אריק מטפל בהצעה ובתשלום.' ?></p>
    <form method="get"><input type="hidden" name="tab" value="quotes"><label>פרויקט<select name="project" required><option value="">בחר פרויקט</option><?php foreach ($projects as $id => $p): ?><option value="<?= portal_h($id) ?>" <?= $id === $projectId ? 'selected' : '' ?>><?= portal_h($p['title']) ?></option><?php endforeach; ?></select></label><button class="button" type="submit">הצג לקוחות</button></form>
    <?php if ($projectId === '') { return; }
    $residents = portal_handover_residents($projectId);
    $_SESSION['upgrade_submission'] = bin2hex(random_bytes(24));
    ?>
    <form method="post" class="upgrade-builder">
      <?php portal_upgrade_form_fields('upgrade_create'); ?><input type="hidden" name="submission_token" value="<?= portal_h($_SESSION['upgrade_submission']) ?>"><input type="hidden" name="project" value="<?= portal_h($projectId) ?>">
      <label>דייר<select name="resident" required><option value="">בחר דייר</option><?php foreach ($residents as $r): ?><option value="<?= portal_h($r['item_id']) ?>"><?= portal_h($r['name'] . ' — דירה ' . $r['apartment']) ?></option><?php endforeach; ?></select></label>
      <fieldset><legend>מה הלקוח ביקש?</legend><?php foreach (portal_upgrade_request_kinds() as $id => $label): ?><label><input type="checkbox" name="requested[]" value="<?= portal_h($id) ?>"> <?= portal_h($label) ?></label><?php endforeach; ?></fieldset>
      <label>תיאור הבקשה והתשתית הקיימת<textarea name="scope" maxlength="2000" required></textarea></label>
      <button type="submit" class="button button--primary"><?= $arik ? 'המשך לבחירת ציוד ותמחור' : 'העבר לאריק' ?></button>
    </form>
    <?php
}


function portal_upgrade_render_rate_table(): void
{
    $rates = portal_upgrade_commission_rates();
    $rows = [
        ['תכנות לחצן מעבר להגדרת הקבלן', 5000, 'scene_change'],
        ['תכנות מפסק שלם מעבר להגדרת הקבלן', 20000, 'scene_change'],
        ['תכנות תרחיש בקונטרולר — לשעה, ללא הסכם שירות מאומת', portal_upgrade_controller_hour_cents(false), 'controller_scene'],
        ['תכנות תרחיש בקונטרולר — לשעה, בהסכם שירות מאומת', portal_upgrade_controller_hour_cents(true), 'controller_scene'],
        ['תכנות מרחוק — התערבות אחת, לא לפי שעה', portal_upgrade_remote_intervention_cents(), 'remote_programming'],
    ];
    foreach (portal_upgrade_catalog() as $id => $item) { $rows[] = [$item['name'], $item['cents'], portal_upgrade_product_category($id)]; }
    $rows[] = ['מסגרת זכוכית נפרדת, לא מסגרת הכלולה בשקע', null, 'glass_frame'];
    $rows[] = ['שעת התקנה רגילה / שעות עבודה נוספות', null, 'noncommissionable'];
    echo '<details><summary>טבלת העמלות הפנימית</summary><p>לא מחירון ללקוח. רק אריק מתמחר ושולח הצעה. העמלה מחושבת לכל שורה אחרי הנחה ולפני מע״מ, ורק אחרי שאריק מאשר שהתקבל תשלום. בפיילוט הסכום למעקב ובדיקת סוף החודש, ללא העברה אוטומטית.</p>';
    echo '<table><thead><tr><th scope="col">שדרוג</th><th scope="col">מחיר בסיס לפני מע״מ</th><th scope="col">עמלה</th><th scope="col">דוגמה ללא הנחה</th></tr></thead><tbody>';
    foreach ($rows as [$name, $base, $category]) {
        $rate = $rates[$category];
        $price = $base === null ? 'לפי הצעת אריק' : portal_upgrade_money($base);
        echo '<tr><th scope="row">' . portal_h($name) . '</th><td>' . portal_h($price) . '</td><td>' . $rate . '%</td><td>' .
            ($base === null ? '—' : portal_h(portal_upgrade_money(intdiv($base * $rate + 50, 100)))) . '</td></tr>';
    }
    echo '</tbody></table></details>';
}
