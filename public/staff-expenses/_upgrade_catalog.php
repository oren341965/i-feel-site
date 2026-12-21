<?php
declare(strict_types=1);

// Owner-approved resident service prices, 2026-12-04. Integer agorot, excluding VAT.
// Separate from developer-specific catalogs: do not inherit their installation prices.
function portal_upgrade_catalog(): array
{
    return [
        'gp9' => ['name' => 'מפסק 9 הפעלות לבן GP9', 'model' => 'TouchWand GP9', 'cents' => 125000, 'image' => '/gp9/assets/gp9-installed-switch-20261105.jpg', 'description' => 'תשעה לחצני מגע לשליטה בתאורה ובתרחישי הבית. תצורת המעגלים והסימונים תיקבע בהזמנה.', 'spec' => 'Z-Wave. התאמת גרסה, בקר, עומסים וקופסה קיימת נבדקת לפני ההתקנה.', 'source' => '/gp9/assets/gp9-installation-guide.pdf'],
        'glass2' => ['name' => 'מפסק זכוכית שני לחצנים', 'model' => 'Glasswand 2-b w', 'cents' => 42500, 'image' => '/shviro-ganei-tikva/assets/sku/glass-2b.jpg', 'description' => 'שני לחצני מגע לתאורה, בגימור זכוכית לבנה ועם חיווי הפעלה.', 'spec' => 'נדרש מוליך אפס קיים. התאמה למערכת ולקופסה הקיימות לפני אספקה. המחיר אינו כולל התקנה.', 'source' => '/shviro-ganei-tikva/'],
        'socket1' => ['name' => 'שקע חשמל בודד כולל מסגרת זכוכית', 'model' => 'שקע רגיל בגימור זכוכית', 'cents' => 17500, 'image' => '/assets/glass-sockets/white-glass-power-socket.jpg', 'description' => 'שקע חשמל בודד בגימור זכוכית; מסגרת הזכוכית הבודדת כלולה במחיר.', 'spec' => 'מנגנון וקופסה קיימת תואמים. הגימור אינו מקנה שליטה חכמה.', 'source' => '/glass-socket-products/white-socket/'],
        'socket2' => ['name' => 'שקע חשמל כפול', 'model' => 'שקע כפול בגימור זכוכית', 'cents' => 22500, 'image' => '/assets/glass-sockets/glass-frame-display.jpg', 'description' => 'שתי נקודות חשמל בגימור זכוכית. תמונת סדרת המסגרות להמחשת הגימור.', 'spec' => 'יש לאשר התאמת המנגנון והמסגרת לקופסה הקיימת לפני הזמנה.', 'source' => '/glass-socket-products/white-socket/'],
        'usb' => ['name' => 'שקע USB', 'model' => 'שקע USB בגימור זכוכית', 'cents' => 42500, 'image' => '/assets/glass-sockets/white-glass-usb-socket.jpg', 'description' => 'נקודת טעינה בגימור זכוכית המשתלבת עם שקעי הבית.', 'spec' => 'סוג המחברים והספק הטעינה לפי הדגם שיאושר בהזמנה.', 'source' => '/glass-socket-products/white-socket/'],
        'alarm_basic' => ['name' => 'מערכת אזעקה אלחוטית בסיסית', 'model' => 'דגם ותכולה לפי מפרט מאושר', 'cents' => 300000, 'image' => '/assets/ifeel-logo.png', 'description' => 'מערכת אזעקה אלחוטית בסיסית. אריק מפרט בהצעה את הרכזת, הרכיבים וההחרגות לפני השליחה.', 'spec' => 'ההרכב והתאימות טעונים אימות לפי האתר. אין להניח שגלאים מסוימים או התקנה כלולים.', 'source' => '/catalogs/'],
        'sensibo' => ['name' => 'יחידת Sensibo IR למזגן', 'model' => 'Sensibo — דגם לפי התאמה', 'cents' => 24500, 'image' => '/shviro-ganei-tikva/assets/sku/sensibo-sky.jpg', 'description' => 'שליטה במזגן תואם באמצעות IR ו-Wi-Fi. בתמונה Sensibo Sky להמחשה.', 'spec' => 'נדרשת התאמת שלט המזגן וקליטת Wi-Fi. המחיר אינו כולל התקנה ותכנות.', 'source' => 'https://sensibo.com/products/sensibo-sky'],
    ];
}

function portal_upgrade_calculate(array $quantities, string $hours, string $mode, bool $contractVerified, string $frameQuantity = '0', int $frameUnit = 0, int $discount = 0, string $sceneButtons = '', string $sceneSwitches = '', string $controllerHours = '0', bool $controllerContractVerified = false, bool $remoteProgramming = false): array
{
    if (!preg_match('/^[0-9]{1,2}$/D', $hours) || (int) $hours > 16) {
        throw new InvalidArgumentException('יש לבחור 0 עד 16 שעות שלמות. חלקי שעה דורשים תמחור נפרד מאושר.');
    }
    if (!in_array($mode, ['standard', 'contract_scenes'], true) || ($mode === 'contract_scenes' && !$contractVerified)) {
        throw new InvalidArgumentException('תעריף הסכם דורש אימות הסכם שירות תקף.');
    }
    if (!preg_match('/^[0-9]{1,2}$/D', $frameQuantity) || (int) $frameQuantity > 30 || isset($quantities['frame'])
        || (((int) $frameQuantity > 0) !== ($frameUnit > 0))) {
        throw new InvalidArgumentException('מסגרת זכוכית נפרדת מחייבת כמות ומחיר יחידה מפורש של אריק.');
    }
    if ($discount < 0 || $discount > 100) { throw new InvalidArgumentException('הנחה חייבת להיות בין 0 ל־100 אחוז.'); }
    $sceneLines = portal_upgrade_scene_lines($sceneButtons, $sceneSwitches, $discount);
    if (!preg_match('/^[0-9]{1,2}$/D', $controllerHours) || (int) $controllerHours > 16) {
        throw new InvalidArgumentException('יש להזין עד 16 שעות שלמות לשינוי תרחיש בקונטרולר.');
    }
    if ((int) $controllerHours > 0) {
        if ($sceneLines !== []) { throw new InvalidArgumentException('שינוי תרחיש בקונטרולר מתומחר בנפרד מתכנות לחצנים ומפסקים.'); }
        $rate = portal_upgrade_controller_hour_cents($controllerContractVerified);
        $unitNet = intdiv($rate * (100 - $discount) + 50, 100);
        $sceneLines[] = ['basis' => 'controller_hour', 'location' => '', 'quantity' => (int) $controllerHours,
            'unit_list_cents' => $rate, 'unit_net_cents' => $unitNet, 'total_cents' => $unitNet * (int) $controllerHours,
            'contract_verified' => $controllerContractVerified];
    }
    if ($remoteProgramming) {
        foreach ($quantities as $quantity) {
            if (!is_scalar($quantity) || !preg_match('/^(?:0|00)$/D', (string) $quantity)) {
                throw new InvalidArgumentException('תכנות מרחוק הוא התערבות אחת בהצעה נפרדת, ללא ציוד.');
            }
        }
        if ($sceneLines !== [] || (int) $hours !== 0 || (int) $frameQuantity !== 0 || $frameUnit !== 0 || $mode !== 'standard') {
            throw new InvalidArgumentException('תכנות מרחוק מתומחר פעם אחת בהצעה נפרדת, ללא תכנות אחר או שעות עבודה.');
        }
        $rate = portal_upgrade_remote_intervention_cents();
        $unitNet = intdiv($rate * (100 - $discount) + 50, 100);
        $sceneLines[] = ['basis' => 'remote_intervention', 'location' => '', 'quantity' => 1,
            'unit_list_cents' => $rate, 'unit_net_cents' => $unitNet, 'total_cents' => $unitNet];
    }
    if ($sceneLines !== [] && ((int) $hours !== 0 || $mode !== 'standard')) {
        throw new InvalidArgumentException('אין להוסיף שעות עבודה להצעה עם שורות תכנות תרחישים. עבודה נפרדת דורשת הצעה נפרדת.');
    }
    $catalog = portal_upgrade_catalog(); $lines = []; $net = 0; $list = 0;
    if ((int) $frameQuantity > 0) {
        $catalog['frame'] = ['name' => 'מסגרת זכוכית נפרדת', 'model' => 'דגם וגימור לפי מפרט ההצעה', 'cents' => $frameUnit,
            'image' => '/assets/glass-sockets/glass-frame-display.jpg', 'description' => 'מסגרת זכוכית המתומחרת בנפרד, ולא מסגרת שכבר כלולה בשקע.',
            'spec' => 'התאמה לפי תשתית, מנגנון ומספר מודולים.', 'source' => '/glass-socket-products/white-socket/'];
        $quantities['frame'] = $frameQuantity;
    }
    foreach ($quantities as $id => $quantity) {
        if (!isset($catalog[$id]) || !is_scalar($quantity) || !preg_match('/^[0-9]{1,2}$/D', (string) $quantity) || (int) $quantity > 30) {
            throw new InvalidArgumentException('פריט או כמות אינם תקינים.');
        }
        if ((int) $quantity === 0) { continue; }
        $item = $catalog[$id]; $item['id'] = $id; $item['quantity'] = (int) $quantity;
        $item['unit_net_cents'] = (int) round($item['cents'] * (100 - $discount) / 100);
        $item['total_cents'] = $item['unit_net_cents'] * $item['quantity'];
        $list += $item['cents'] * $item['quantity'];
        $net += $item['total_cents']; $lines[] = $item;
    }
    $h = (int) $hours;
    if ($mode === 'contract_scenes' && $lines !== []) {
        throw new InvalidArgumentException('תעריף ההסכם מיועד להצעת תכנות תרחישים בלבד, ללא התקנת ציוד.');
    }
    if ($lines === [] && $h === 0 && $sceneLines === []) { throw new InvalidArgumentException('יש לבחור ציוד או שעות עבודה.'); }
    $labor = $h === 0 ? 0 : ($mode === 'contract_scenes' ? $h * 25000 : 59800 + ($h - 1) * 39800);
    $laborList = $labor; $labor = (int) round($laborList * (100 - $discount) / 100);
    $list += $laborList; $net += $labor;
    foreach ($sceneLines as $scene) {
        $list += $scene['unit_list_cents'] * $scene['quantity'];
        $net += $scene['total_cents'];
    }
    $vat = (int) round($net * 18 / 100);
    return ['lines' => $lines, 'scene_lines' => $sceneLines, 'hours' => $h, 'mode' => $mode, 'labor_cents' => $labor, 'net_cents' => $net, 'vat_cents' => $vat, 'total_cents' => $net + $vat, 'vat_percent' => 18, 'labor_list_cents' => $laborList, 'list_cents' => $list, 'discount_percent' => $discount, 'pricebook_version' => 'oren-2026-12-04'];
}


// One physical switch identifier per row. Per-button rows are "Switch-ID | Button-count".
function portal_upgrade_scene_lines(string $buttons, string $switches, int $discount): array
{
    $lines = []; $seen = [];
    foreach (['button' => $buttons, 'switch' => $switches] as $basis => $text) {
        foreach (preg_split('/\R/u', trim($text)) ?: [] as $raw) {
            if (trim($raw) === '') { continue; }
            $parts = array_map('trim', explode('|', $raw));
            if (count($parts) !== ($basis === 'button' ? 2 : 1)
                || !preg_match('/^[\p{L}\p{N}][\p{L}\p{N} \t._\/-]{0,79}$/uD', $parts[0])) {
                throw new InvalidArgumentException('יש להזין מזהה פיזי ייחודי למפסק. בתמחור לפי לחצן כתבו מזהה | כמות.');
            }
            if ($basis === 'button' && !preg_match('/^(?:[1-9]|[12][0-9]|30)$/D', $parts[1])) {
                throw new InvalidArgumentException('כמות הלחצנים למפסק חייבת להיות בין 1 ל־30.');
            }
            $location = preg_replace('/[ \t]+/u', ' ', $parts[0]);
            $key = strtolower(preg_replace('/[^\p{L}\p{N}]+/u', '', $location));
            if (isset($seen[$key])) { throw new InvalidArgumentException('אותו מפסק כבר תומחר. בחרו תמחור לפי לחצנים או לפי מפסק שלם, לא שניהם.'); }
            $seen[$key] = true;
            if (count($seen) > 40) { throw new InvalidArgumentException('ניתן לתמחר עד 40 מפסקים בהצעה אחת.'); }
            $quantity = $basis === 'button' ? (int) $parts[1] : 1;
            $unit = $basis === 'button' ? 5000 : 20000;
            $unitNet = intdiv($unit * (100 - $discount) + 50, 100);
            $lines[] = ['basis' => $basis, 'location' => $location, 'quantity' => $quantity,
                'unit_list_cents' => $unit, 'unit_net_cents' => $unitNet, 'total_cents' => $unitNet * $quantity];
        }
    }
    return $lines;
}


function portal_upgrade_controller_hour_cents(bool $contractVerified): int
{
    // Independent owner-approved controller programming rate, not regular labor.
    return $contractVerified ? 25000 : 39800;
}


function portal_upgrade_remote_intervention_cents(): int
{
    return 25000; // Owner-approved flat price for one remote programming intervention.
}
