<?php
declare(strict_types=1);

function portal_format_datetime(string $value): string
{
    if ($value === '') {
        return '';
    }
    try {
        return (new DateTimeImmutable($value))->setTimezone(new DateTimeZone('Asia/Jerusalem'))->format('d/m/Y H:i');
    } catch (Throwable $error) {
        return $value;
    }
}

function payment_method_label(string $value): string
{
    $labels = [
        'company_card' => 'כרטיס חברה',
        'private_card' => 'כרטיס פרטי',
        'cash' => 'מזומן',
        'bank_transfer' => 'העברה בנקאית',
        'other' => 'אחר',
    ];
    return $labels[$value] ?? $value;
}

function travel_category_label(string $value): string
{
    $labels = [
        'flight' => 'טיסות וכרטיסי טיסה',
        'hotel' => 'מלון / לינה',
        'meals' => 'אוכל וארוחות',
        'car_rental' => 'השכרת רכב',
        'local_transport' => 'מוניות / תחבורה ציבורית / נסיעות',
        'parking' => 'חניה',
        'communications' => 'תקשורת / סלולר',
        'insurance_visa' => 'ביטוח / אשרה',
        'conference' => 'כנס / תערוכה',
        'purchases' => 'רכישות וקניות',
        'baggage' => 'כבודה ותוספות טיסה',
        'tips' => 'טיפים ושירות',
        'other' => 'אחר',
    ];
    return $labels[$value] ?? $value;
}

function vehicle_category_label(string $value): string
{
    $labels = [
        'fuel' => 'דלק',
        'service' => 'טיפול תקופתי',
        'repair' => 'תיקון',
        'parking' => 'חניה',
        'toll' => 'כבישי אגרה',
        'insurance' => 'ביטוח',
        'licensing' => 'רישוי / טסט',
        'washing' => 'שטיפה',
        'rental' => 'השכרת רכב',
        'transport' => 'מונית / תחבורה',
        'other' => 'אחר',
    ];
    return $labels[$value] ?? $value;
}

function general_category_label(string $value): string
{
    $labels = [
        'office' => 'משרד וציוד משרדי',
        'equipment' => 'ציוד וכלים',
        'supplier' => 'ספק / קבלן משנה',
        'hospitality' => 'אירוח וכיבוד',
        'shipping' => 'משלוח ושליחויות',
        'parking' => 'חניה ונסיעות',
        'software' => 'תוכנה ומנויים',
        'training' => 'הדרכה / כנס',
        'other' => 'אחר',
    ];
    return $labels[$value] ?? $value;
}

function portal_nav(string $tab, array $user): void
{
    require_once __DIR__ . '/_supplier_invoice_access.php';
    $supplierInvoiceUrl = portal_supplier_invoice_url($user);
    ?>
    <nav class="tabs" aria-label="ניווט אזור עובדים">
        <?php if ($supplierInvoiceUrl !== null): ?>
            <a href="<?= portal_h($supplierInvoiceUrl) ?>" class="tab" target="_blank" rel="noopener noreferrer">חשבוניות ספקים</a>
            <a href="<?= portal_h(portal_url(['tab' => 'active_loans'])) ?>" class="tab<?= $tab === 'active_loans' ? ' is-active' : '' ?>">הלוואות פעילות</a>
            <a href="<?= portal_h(portal_url(['tab' => 'authority_payments'])) ?>" class="tab<?= $tab === 'authority_payments' ? ' is-active' : '' ?>">תשלומי רשויות</a>
        <?php endif; ?>
        <a href="<?= portal_h(portal_url(['tab' => 'quotes'])) ?>" class="tab<?= $tab === 'quotes' ? ' is-active' : '' ?>">הצעות שדרוג לבית</a>
        <a href="<?= portal_h(portal_url(['tab' => 'new'])) ?>" class="tab<?= $tab === 'new' ? ' is-active' : '' ?>">דיווח חדש</a>
        <a href="<?= portal_h(portal_url(['tab' => 'history'])) ?>" class="tab<?= $tab === 'history' ? ' is-active' : '' ?>">ההוצאות שלי</a>
        <a href="<?= portal_h(portal_url(['tab' => 'profile'])) ?>" class="tab<?= $tab === 'profile' ? ' is-active' : '' ?>">הפרטים והרכב שלי</a>
        <?php if (portal_vehicles_for_employee($user) !== []): ?>
            <a href="<?= portal_h(portal_url(['tab' => 'my_vehicle'])) ?>" class="tab tab--vehicle<?= $tab === 'my_vehicle' ? ' is-active' : '' ?>">🚙 הרכב שלי</a>
        <?php endif; ?>
        <a href="<?= portal_h(portal_url(['tab' => 'handovers'])) ?>" class="tab tab--handover<?= $tab === 'handovers' ? ' is-active' : '' ?>">מסירות דיירים</a>
        <a href="<?= portal_h(portal_url(['tab' => 'supervision'])) ?>" class="tab tab--supervision<?= $tab === 'supervision' ? ' is-active' : '' ?>">טופס פיקוח</a>
        <a href="<?= portal_h(portal_base_path()) ?>mcohome.php" class="tab<?= $tab === 'mcohome' ? ' is-active' : '' ?>">תקלות MCOHome</a>
        <a href="<?= portal_h(portal_installation_form_url()) ?>" class="tab" target="_blank" rel="noopener noreferrer">סיום התקנה ↗</a>
        <?php if (function_exists('portal_closeout_can_view') && portal_closeout_can_view($user)): ?>
            <a href="<?= portal_h(portal_url(['tab' => 'closeout'])) ?>" class="tab<?= $tab === 'closeout' ? ' is-active' : '' ?>">השלמות התקנה</a>
        <?php endif; ?>
        <?php if (($user['role'] ?? '') === 'admin'): ?>
            <a href="<?= portal_h(portal_url(['tab' => 'reports'])) ?>" class="tab<?= $tab === 'reports' ? ' is-active' : '' ?>">דיווחים ומסמכים</a>
            <a href="<?= portal_h(portal_url(['tab' => 'employees'])) ?>" class="tab<?= $tab === 'employees' ? ' is-active' : '' ?>">עובדים וימי הולדת</a>
            <a href="<?= portal_h(portal_url(['tab' => 'vehicles'])) ?>" class="tab<?= $tab === 'vehicles' ? ' is-active' : '' ?>">רכבי עובדים</a>
            <a href="<?= portal_h(portal_url(['tab' => 'work_stats'])) ?>" class="tab<?= $tab === 'work_stats' ? ' is-active' : '' ?>">סטטיסטיקת עבודות</a>
        <?php endif; ?>
    </nav>
    <?php
}
