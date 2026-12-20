<?php
declare(strict_types=1);

const STAFF_DOC_TYPES = [
    'id' => 'תעודת זהות',
    'id_back' => 'תעודת זהות, צד אחורי',
    'license' => 'רישיון נהיגה',
    'license_back' => 'רישיון נהיגה, צד אחורי',
];

function staff_doc_key(array $person): string
{
    return hash('sha256', $person['email'] . "\0" . $person['name']);
}

function staff_doc_access(array $user, array $person, bool $write = false): bool
{
    if (($user['role'] ?? '') === 'admin') return true;
    return !$write && ($user['role'] ?? '') === 'employee'
        && in_array($user['auth_method'] ?? '', ['company_email_code', 'remembered_device'], true)
        && $person['email'] !== '' && $person['email'] === ($user['email'] ?? '');
}

function staff_doc_dir(array $person): string
{
    return portal_storage_root() . '/staff-private/' . staff_doc_key($person);
}

function staff_doc_expiry(string $date): string
{
    if ($date === '') return '';
    $d = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    if (!$d || $d->format('Y-m-d') !== $date) throw new RuntimeException('תאריך לא תקין');
    if ($d < new DateTimeImmutable('today')) return 'פג תוקף';
    return $d <= new DateTimeImmutable('today +30 days') ? 'יש לחדש בקרוב' : '';
}

function staff_doc_handle(array $user, bool $write): void
{
    if ($write) portal_verify_csrf();
    $args = $write ? $_POST : $_GET;
    $type = (string)($args['kind'] ?? '');
    $person = null;
    foreach (portal_employee_directory() as $entry) {
        if (staff_doc_key($entry) === ($args['owner'] ?? '')) $person = $entry;
    }
    if (!$person || !isset(STAFF_DOC_TYPES[$type]) || !staff_doc_access($user, $person, $write)) {
        http_response_code(403);
        exit;
    }
    $dir = staff_doc_dir($person);
    $meta = $dir . '/' . $type . '.json';
    if ($write) {
        $expiry = portal_post('expiry', 16);
        staff_doc_expiry($expiry);
        $file = $_FILES['document'] ?? [];
        $tmp = $file['tmp_name'] ?? '';
        if (($file['error'] ?? -1) !== UPLOAD_ERR_OK || !is_string($tmp) || !is_uploaded_file($tmp)
            || filesize($tmp) < 1 || filesize($tmp) > 10485760) {
            throw new RuntimeException('יש לבחור קובץ עד 10 מגה');
        }
        $ext = ['application/pdf'=>'pdf','image/jpeg'=>'jpg','image/png'=>'png'][(new finfo(FILEINFO_MIME_TYPE))->file($tmp)] ?? '';
        if (!$ext || ($ext === 'pdf' ? file_get_contents($tmp, false, null, 0, 5) !== '%PDF-' : !@getimagesize($tmp))) {
            throw new RuntimeException('יש לצרף PDF, JPEG או PNG תקין');
        }
        portal_ensure_directory($dir);
        $lock = fopen($meta . '.lock', 'c');
        if (!$lock || !flock($lock, LOCK_EX)) throw new RuntimeException('לא ניתן לשמור כעת');
        try {
            $previous = portal_json_read($meta);
            if ($previous && empty($_POST['replace'])) throw new RuntimeException('כבר קיים מסמך. יש לאשר החלפה.');
            $name = bin2hex(random_bytes(16)) . '.' . $ext;
            if (!move_uploaded_file($tmp, $dir . '/' . $name)) throw new RuntimeException('שמירת הקובץ נכשלה');
            chmod($dir . '/' . $name, 0600);
            try {
                portal_json_write($meta, ['file'=>$name,'expiry'=>$expiry]);
            } catch (Throwable $e) {
                @unlink($dir . '/' . $name);
                throw $e;
            }
            if (preg_match('/^[a-f0-9]{32}\.(pdf|jpg|png)$/D', $previous['file'] ?? '')) @unlink($dir . '/' . $previous['file']);
        } finally {
            fclose($lock);
        }
        portal_audit('staff_doc_save', ['owner'=>staff_doc_key($person),'kind'=>$type]);
        portal_redirect(['tab'=>'employees','saved'=>staff_doc_key($person)]);
    }
    $name = portal_json_read($meta)['file'] ?? '';
    if (!preg_match('/^[a-f0-9]{32}\.(pdf|jpg|png)$/D', $name, $parts) || !is_file($dir . '/' . $name)) {
        http_response_code(404);
        exit;
    }
    portal_audit('staff_doc_download', ['owner'=>staff_doc_key($person),'kind'=>$type]);
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="' . $type . '.' . $parts[1] . '"');
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    readfile($dir . '/' . $name);
    exit;
}

function staff_doc_render(array $user, bool $manage): void
{
    if ($manage && ($user['role'] ?? '') !== 'admin') return;
    ?><section class="card"><h2>מסמכים אישיים</h2>
    <p>גישה לעובד ולהנהלה בלבד. תזכורת לחידוש מופיעה כאן 30 יום מראש.</p><?php
    foreach (portal_employee_directory() as $person) {
        if (!$manage && $person['email'] !== ($user['email'] ?? '')) continue;
        if (!staff_doc_access($user,$person)) continue;
        $key = staff_doc_key($person);
        $rows = [];
        $alerts = [];
        foreach (STAFF_DOC_TYPES as $type=>$label) {
            $row = portal_json_read(staff_doc_dir($person) . '/' . $type . '.json');
            $rows[$type] = $row;
            $warning = staff_doc_expiry($row['expiry'] ?? '');
            if ($warning) $alerts[] = $label . ' ' . $warning;
            if (!$row && in_array($type,['id','license'],true)) $alerts[] = 'חסר ' . $label;
        }
        ?><details <?= !$manage || ($_GET['saved'] ?? '') === $key ? 'open' : '' ?>>
        <summary><strong><?= portal_h($person['name']) ?></strong> · <?= portal_h(implode(' · ', $alerts) ?: 'שני המסמכים הועלו') ?></summary>
        <?php foreach ($rows as $type=>$row): ?>
        <p><?= portal_h(STAFF_DOC_TYPES[$type]) ?> ·
        <?php if ($row): ?><a href="<?= portal_h(portal_url(['action'=>'staff_doc_download','owner'=>$key,'kind'=>$type])) ?>">הורדה</a>
        <?= portal_h($row['expiry'] ?: 'ללא תאריך תוקף') ?>
        <?php else: ?>טרם הועלה<?php endif; ?></p>
        <?php endforeach; ?>
        <?php if ($manage): ?>
        <form method="post" enctype="multipart/form-data">
        <input type="hidden" name="action" value="staff_doc_upload">
        <input type="hidden" name="csrf" value="<?= portal_h(portal_csrf_token()) ?>">
        <input type="hidden" name="owner" value="<?= portal_h($key) ?>">
        <label>סוג המסמך<select name="kind" required><option value="">בחירה</option>
        <?php foreach (STAFF_DOC_TYPES as $type=>$label): ?><option value="<?= $type ?>"><?= portal_h($label) ?></option><?php endforeach; ?></select></label>
        <label>תוקף המסמך<input type="date" name="expiry"></label>
        <label>קובץ עד 10 מגה<input type="file" name="document" accept=".pdf,.jpg,.jpeg,.png" required></label>
        <label><input type="checkbox" name="replace" value="1"> אישור החלפת מסמך קיים מאותו סוג</label>
        <button class="button button--primary">שמירה עבור <?= portal_h($person['name']) ?></button>
        </form><?php endif; ?></details><hr><?php
    }
    ?></section><?php
}
