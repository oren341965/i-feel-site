<?php
declare(strict_types=1);

function portal_upgrade_is_arik(array $user): bool
{
    return portal_upgrade_email($user) === IFEEL_UPGRADE_ARIK;
}

function portal_upgrade_local_month(?int $time = null): string
{
    return (new DateTimeImmutable('@' . ($time ?? time())))->setTimezone(new DateTimeZone('Asia/Jerusalem'))->format('Y-m');
}

function portal_upgrade_commission(array $q, string $month): ?array
{
    $basis = 'after_discount_ex_vat'; // Owner approved per line after discount, before VAT.
    $effective = (string) getenv('IFEEL_UPGRADE_COMMISSION_APPROVED_EFFECTIVE_MONTH');
    if ($effective === '') {
        $activation = portal_json_read(portal_storage_root() . '/upgrade-pdf/activation.json');
        // New activity only; never apply the new policy to earlier requests or Arik's own requests.
        if (empty($activation['activated_at']) || empty($q['created_at']) || $q['created_at'] < $activation['activated_at']) { return null; }
        $effective = (string) ($activation['effective_month'] ?? '');
    }
    if (($q['created_by'] ?? '') === IFEEL_UPGRADE_ARIK) { return null; }
    if (!preg_match('/^[0-9]{4}-(0[1-9]|1[0-2])$/D', $effective) || $month < $effective) {
        return null;
    }
    $rates = ['scene_change' => 25, 'product' => 10, 'glass_frame' => 15, 'noncommissionable' => 0];
    $cents = 0; $details = [];
    foreach ($q['commission_lines'] as $row) {
        $category = $row['category']; $amount = $row['cents'];
        $earned = intdiv($amount * $rates[$category] + 50, 100);
        $details[] = ['category' => $category, 'basis_cents' => $amount, 'rate' => $rates[$category], 'cents' => $earned];
        $cents += $earned;
    }
    return ['basis' => $basis, 'effective_month' => $effective, 'month' => $month, 'cents' => $cents, 'details' => $details];
}

function portal_upgrade_ledger(array $quotes, array $user, string $month): array
{
    $email = portal_upgrade_email($user);
    $total = 0; $items = []; $pending = 0;
    foreach ($quotes as $q) {
        if ($email === '' || ($q['created_by'] ?? '') !== $email || ($q['status'] ?? '') !== 'payment_confirmed'
            || ($q['payment_month'] ?? '') !== $month) { continue; }
        if (!is_array($q['commission'] ?? null)) { $pending++; continue; }
        $amount = (int) $q['commission']['cents'];
        $items[$q['id']] = $amount;
        $total += $amount;
    }
    return ['cents' => $total, 'items' => $items, 'unconfigured' => $pending];
}

function portal_upgrade_reference(string $reference): string
{
    $reference = trim($reference);
    if ($reference === '' || strlen($reference) > 400 || preg_match('/[\x00-\x1f\x7f]/', $reference)) {
        throw new RuntimeException('יש להזין אסמכתה תקינה (ללא פרטי כרטיס או חשבון בנק).');
    }
    return $reference;
}

function portal_upgrade_manage(string $id, array $user, string $action, array $data): array
{
    if (!portal_upgrade_is_arik($user)) { throw new RuntimeException('רק אריק מוסמך לפעולה זו.'); }
    $address = portal_upgrade_email($user);
    $path = portal_upgrade_file($id);
    $lock = fopen($path . '.lock', 'c');
    if ($lock === false || !flock($lock, LOCK_EX)) { throw new RuntimeException('הבקשה בטיפול. נסה שוב מאוחר יותר.'); }
    try {
        $q = portal_upgrade_load($id, $user);
        $status = $q['status'] ?? '';
        if (($q['workflow'] ?? '') !== 'arik_v1') { throw new RuntimeException('רשומה ישנה: אין לבצע מעבר אוטומטי או חישוב רטרואקטיבי.'); }
        if ($action === 'upgrade_price') {
            if (!in_array($status, ['internal_request', 'priced_for_review'], true)) { throw new RuntimeException('לא ניתן לשנות הצעה לאחר ניסיון שליחה.'); }
            $p = $data['pricing'];
            $scenes = $p['scene_lines'] ?? [];
            $baseline = $scenes !== [] ? portal_upgrade_reference($data['baseline']) : '';
            $rows = [];
            foreach ($p['lines'] as $line) {
                $rows[] = ['category' => $line['id'] === 'frame' ? 'glass_frame' : 'product', 'cents' => $line['total_cents']];
            }
            foreach ($scenes as $line) { $rows[] = ['category' => 'scene_change', 'cents' => $line['total_cents']]; }
            if ($p['labor_cents'] > 0) { $rows[] = ['category' => 'noncommissionable', 'cents' => $p['labor_cents']]; }
            $q['pricing'] = $p;
            $q['scope'] = $data['scope'];
            $q['baseline_reference'] = $baseline;
            $q['commission_lines'] = $rows;
            $q['pricing_by'] = $address;
            $q['pricing_at'] = gmdate('c');
            $q['pricing_revision'] = bin2hex(random_bytes(16));
            $q['status'] = 'priced_for_review';
        } elseif ($action === 'upgrade_customer_approved') {
            if ($status === 'customer_approved' || $status === 'payment_confirmed') { return $q; }
            if (($q['deliveries'][$q['resident']['email']] ?? '') !== 'accepted_by_transport' || !in_array($status, ['submitted_to_mail', 'delivery_review_required'], true)) {
                throw new RuntimeException('נדרש קודם תיעוד שהצעת ה־PDF הועברה למערכת הדואר עבור הדייר.');
            }
            $q['customer_approval_reference'] = portal_upgrade_reference($data['reference'] ?? '');
            $q['customer_approval_by'] = $address;
            $q['customer_approval_at'] = gmdate('c');
            $q['status'] = 'customer_approved';
        } elseif ($action === 'upgrade_payment_confirmed') {
            if ($status === 'payment_confirmed') { return $q; }
            if ($status !== 'customer_approved' || empty($q['customer_approval_at'])) { throw new RuntimeException('לא ניתן לאשר תשלום לפני תיעוד אישור הדייר להצעה.'); }
            $q['payment_reference'] = portal_upgrade_reference($data['reference'] ?? '');
            $q['payment_by'] = $address;
            $q['payment_confirmed_at'] = gmdate('c');
            $q['payment_month'] = portal_upgrade_local_month();
            $q['commission'] = portal_upgrade_commission($q, $q['payment_month']);
            $q['status'] = 'payment_confirmed';
        } else { throw new InvalidArgumentException('פעולה לא מוכרת.'); }
        portal_json_write($path, $q);
        portal_audit($action, ['quote_id' => $id, 'actor' => $address, 'status' => $q['status']]);
        return $q;
    } finally { flock($lock, LOCK_UN); fclose($lock); }
}

function portal_upgrade_enter_amount(string $amount): int
{
    if ($amount === '') { return 0; }
    if (!preg_match('/^([0-9]{1,6})(?:\.([0-9]{1,2}))?$/D', $amount, $parts)) {
        throw new RuntimeException('סכום אינו תקין. יש להזין שקלים ועד שתי ספרות אחרי הנקודה.');
    }
    return (int) $parts[1] * 100 + (int) str_pad($parts[2] ?? '', 2, '0');
}
