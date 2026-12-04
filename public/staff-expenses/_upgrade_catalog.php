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
        'sensibo' => ['name' => 'יחידת Sensibo IR למזגן', 'model' => 'Sensibo — דגם לפי התאמה', 'cents' => 24500, 'image' => '/shviro-ganei-tikva/assets/sku/sensibo-sky.jpg', 'description' => 'שליטה במזגן תואם באמצעות IR ו-Wi-Fi. בתמונה Sensibo Sky להמחשה.', 'spec' => 'נדרשת התאמת שלט המזגן וקליטת Wi-Fi. המחיר אינו כולל התקנה ותכנות.', 'source' => 'https://sensibo.com/products/sensibo-sky'],
    ];
}

function portal_upgrade_calculate(array $quantities, string $hours, string $mode, bool $contractVerified, string $frameQuantity = '0', int $frameUnit = 0, int $discount = 0): array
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
    if ($lines === [] && $h === 0) { throw new InvalidArgumentException('יש לבחור ציוד או שעות עבודה.'); }
    $labor = $h === 0 ? 0 : ($mode === 'contract_scenes' ? $h * 25000 : 59800 + ($h - 1) * 39800);
    $laborList = $labor; $labor = (int) round($laborList * (100 - $discount) / 100);
    $list += $laborList; $net += $labor; $vat = (int) round($net * 18 / 100);
    return ['lines' => $lines, 'hours' => $h, 'mode' => $mode, 'labor_cents' => $labor, 'net_cents' => $net, 'vat_cents' => $vat, 'total_cents' => $net + $vat, 'vat_percent' => 18, 'labor_list_cents' => $laborList, 'list_cents' => $list, 'discount_percent' => $discount, 'pricebook_version' => 'oren-2026-12-04'];
}
