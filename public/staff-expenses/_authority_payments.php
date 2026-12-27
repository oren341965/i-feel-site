<?php
declare(strict_types=1);

require_once __DIR__ . '/_supplier_invoice_access.php';

function portal_require_authority_payments(array $user): void
{
    if (portal_supplier_invoice_url($user) === null) {
        portal_send_security_headers();
        http_response_code(403);
        exit('אין הרשאה למסך תשלומי הרשויות.');
    }
}

function portal_authority_items(): array
{
    return [
        'vat_input' => 'מע״מ תשומות',
        'vat_output' => 'מע״מ עסקאות (הכנסות)',
        'vat_payment' => 'תשלום מע״מ',
        'income_withholding' => 'ניכויי מס הכנסה',
        'income_advances' => 'מקדמות מס הכנסה',
        'national_insurance' => 'ביטוח לאומי – מעסיק',
    ];
}

function portal_authority_statuses(string $item): array
{
    return in_array($item, ['vat_input', 'vat_output'], true)
        ? ['unchecked' => 'טרם נבדק', 'pending' => 'טרם הושלם', 'checked' => 'נבדק']
        : ['unchecked' => 'טרם אומת', 'unpaid' => 'לא שולם', 'paid' => 'שולם'];
}

function portal_authority_month(string $month): bool
{
    return preg_match('/\A20[0-9]{2}-(?:0[1-9]|1[0-2])\z/', $month) === 1;
}

function portal_authority_path(string $month): string
{
    if (!portal_authority_month($month)) {
        throw new InvalidArgumentException('חודש לא תקין.');
    }
    return portal_storage_root() . '/authority-payments/' . $month . '.json';
}

function portal_handle_authority_payment(array $user): void
{
    portal_require_authority_payments($user);
    portal_verify_csrf();
    $month = portal_post('month', 10);
    $item = portal_post('item', 40);
    $status = portal_post('status', 24);
    $source = trim(portal_post('reference', 180));
    if (!portal_authority_month($month) || !isset(portal_authority_items()[$item])
        || !isset(portal_authority_statuses($item)[$status])
        || ($status === 'paid' && $source === '')) {
        portal_send_security_headers();
        http_response_code(422);
        exit('יש לבחור ערכים תקינים ולציין אסמכתה כאשר מסמנים שולם.');
    }
    $path = portal_authority_path($month);
    portal_ensure_directory(dirname($path));
    $lock = fopen($path . '.lock', 'c');
    if ($lock === false) {
        throw new RuntimeException('לא ניתן לנעול את הגיליון.');
    }
    try {
        if (!flock($lock, LOCK_EX)) {
            throw new RuntimeException('לא ניתן לנעול את הגיליון.');
        }
        $rows = portal_json_read($path);
        $rows[$item] = [
            'status' => $status,
            'reference' => $source,
            'updated_by' => (string) $user['email'],
            'updated_at' => gmdate('c'),
        ];
        portal_json_write($path, $rows);
    } finally {
        fclose($lock);
    }
    portal_redirect(['tab' => 'authority_payments', 'month' => $month]);
}

function portal_render_authority_payments(): void
{
    $month = (string) ($_GET['month'] ?? '');
    if (!portal_authority_month($month)) {
        $month = (new DateTimeImmutable('now', new DateTimeZone('Asia/Jerusalem')))->format('Y-m');
    }
    $rows = portal_json_read(portal_authority_path($month));
    ?>
    <section class="card form-card">
      <h1>תשלומי רשויות</h1>
      <p>מעקב ידני לפי חודש דיווח. אפשר להיעזר בדוח ההוצאות להזנת אסמכתה, אך דוח הוצאות לבדו אינו אישור תשלום. המדור אינו מבצע תשלומים או דיווחים.</p>
      <form method="get" action="<?= portal_h(portal_url()) ?>">
        <input type="hidden" name="tab" value="authority_payments">
        <label>חודש דיווח <input type="month" name="month" required value="<?= portal_h($month) ?>"></label>
        <button type="submit" class="button button--secondary">הצגת חודש</button>
      </form>
      <?php foreach (portal_authority_items() as $key => $label):
          $row = $rows[$key] ?? [];
          $status = $row['status'] ?? 'unchecked';
          ?>
        <form method="post" action="<?= portal_h(portal_url(['tab' => 'authority_payments', 'month' => $month])) ?>">
          <h2><?= portal_h($label) ?></h2>
          <input type="hidden" name="action" value="save_authority_payment">
          <input type="hidden" name="csrf" value="<?= portal_h(portal_csrf_token()) ?>">
          <input type="hidden" name="month" value="<?= portal_h($month) ?>">
          <input type="hidden" name="item" value="<?= portal_h($key) ?>">
          <label>סטטוס
            <select name="status">
              <?php foreach (portal_authority_statuses($key) as $value => $caption): ?>
                <option value="<?= portal_h($value) ?>"<?= $value === $status ? ' selected' : '' ?>><?= portal_h($caption) ?></option>
              <?php endforeach; ?>
            </select>
          </label>
          <label>אסמכתה / הערה <input name="reference" maxlength="180" value="<?= portal_h((string) ($row['reference'] ?? '')) ?>"></label>
          <button type="submit" class="button button--secondary">שמירה</button>
        </form>
      <?php endforeach; ?>
    </section>
    <?php
}
