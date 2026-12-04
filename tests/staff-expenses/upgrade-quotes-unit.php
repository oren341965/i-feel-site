<?php
declare(strict_types=1);
$root = dirname(__DIR__, 2);
define('EXPENSE_PORTAL_STORAGE_PATH', sys_get_temp_dir() . '/ifeel-upgrade-test-' . bin2hex(random_bytes(8)));
$_SERVER['HTTP_HOST'] = 'localhost'; $_SERVER['DOCUMENT_ROOT'] = $root . '/public';
$_SERVER['SCRIPT_NAME'] = '/staff-expenses/index.php';
require $root . '/public/staff-expenses/_bootstrap.php';
require $root . '/public/staff-expenses/_email_auth.php';
require $root . '/public/staff-expenses/_upgrade_quotes.php';
function expect_quote(bool $value, string $message): void { if (!$value) { throw new RuntimeException($message); } }
function rejects_quote(callable $fn): void { $thrown = false; try { $fn(); } catch (Throwable $e) { $thrown = true; } expect_quote($thrown, 'Expected rejection'); }
$oren = ['email' => 'oren@i-feel.co.il']; $arik = ['email' => 'support@i-feel.co.il'];
$tech = ['email' => 'technician@i-feel.co.il', 'role' => 'admin'];
$quantities = ['gp9' => 1, 'glass2' => 1, 'socket1' => 1, 'sensibo' => 1];
$p = portal_upgrade_calculate($quantities, '1', 'standard', false);
expect_quote($p['total_cents'] === 317774, 'One-hour owner-approved total');
expect_quote(portal_upgrade_calculate($quantities, '2', 'standard', false)['total_cents'] === 364738, 'Two-hour total');
expect_quote(portal_upgrade_calculate([], '2', 'contract_scenes', true)['net_cents'] === 50000, 'Contract scene rate');
rejects_quote(static function () { portal_upgrade_calculate([], '1', 'contract_scenes', false); });
rejects_quote(static function () use ($quantities) { portal_upgrade_calculate($quantities, '1', 'contract_scenes', true); });
rejects_quote(static function () { portal_upgrade_calculate(['fake' => 1], '1', 'standard', false); });
rejects_quote(static function () { portal_upgrade_calculate(['gp9' => -1], '1', 'standard', false); });
rejects_quote(static function () { portal_upgrade_calculate([], '1.5', 'standard', false); });
$team = static function () use ($tech) { return ['data' => ['teams' => [['id' => '1461383', 'users' => [
    ['email' => $tech['email'], 'status' => 'ACTIVE', 'kind' => 'member'],
    ['email' => 'disabled@i-feel.co.il', 'status' => 'INACTIVE', 'kind' => 'member'],
    ['email' => 'guest@i-feel.co.il', 'status' => 'ACTIVE', 'kind' => 'guest'],
    ['email' => 'tech@i-feel.co.il', 'status' => 'ACTIVE', 'kind' => 'member'],
    ['email' => 'oren@i-feel.co.il', 'status' => 'ACTIVE', 'kind' => 'admin'],
]]]]]; };
putenv('IFEEL_UPGRADE_PDF_SEND_ENABLED=0');
expect_quote(!portal_upgrade_can_send($tech, $team), 'Disabled server flag blocks a known tech');
putenv('IFEEL_UPGRADE_PDF_SEND_ENABLED=1');
expect_quote(portal_upgrade_can_send($tech, $team) && portal_upgrade_can_send($arik, $team), 'Active team technician and service manager');
expect_quote(!portal_upgrade_can_send($oren, $team) && !portal_upgrade_can_send(['role' => 'admin'], $team), 'No owner involvement or role-only authority');
foreach (['disabled', 'guest', 'tech', 'someone'] as $name) {
    expect_quote(!portal_upgrade_can_send(['email' => $name . '@i-feel.co.il'], $team), 'Non-active, guest, shared or unrelated identity cannot send');
}
expect_quote(!portal_upgrade_can_send($tech, static function () { throw new RuntimeException('scope missing'); }), 'Teams API outage fails closed');
$q = ['id' => bin2hex(random_bytes(16)), 'number' => 'V03-TEST', 'created_by' => $tech['email'], 'created_at' => gmdate('c'), 'pricing' => $p, 'scope' => '<script>bad</script>', 'resident' => ['project_id' => 'group', 'item_id' => '123', 'name' => '<Test>', 'email' => 'test@example.invalid', 'apartment' => '1', 'project_title' => 'Test project']];
portal_upgrade_assert_review($q['resident'], $p, $q['resident']['email'], '317774');
rejects_quote(static function () use ($q, $p) { portal_upgrade_assert_review($q['resident'], $p, $q['resident']['email'], '317700'); });
rejects_quote(static function () use ($q, $p) { portal_upgrade_assert_review($q['resident'], $p, 'wrong@example.invalid', '317774'); });
portal_json_write(portal_upgrade_file($q['id']), $q);
expect_quote(portal_upgrade_can_view($q, $arik) && portal_upgrade_can_view($q, $tech), 'Manager and author can view');
expect_quote(!portal_upgrade_can_view($q, ['email' => 'someone@i-feel.co.il']), 'Other employee cannot view');
rejects_quote(static function () use ($q) { portal_upgrade_load($q['id'], ['email' => 'someone@i-feel.co.il']); });
$html = portal_upgrade_document($q, true);
expect_quote(strpos($html, 'glass-2b.jpg') !== false && strpos($html, 'https://i-feel.co.il/gp9/') !== false, 'Actual two-button image and absolute email assets');
expect_quote(strpos($html, '<script>bad') === false && strpos($html, '&lt;script&gt;') !== false, 'Escape customer-facing scope');
foreach (portal_upgrade_catalog() as $item) { expect_quote(is_file($root . '/public' . $item['image']), 'Image exists'); }
$sent = [];
$pdfHashes = [];
$rendererCalls = 0;
$fakePdf = static function ($quote) use (&$rendererCalls): string {
    $rendererCalls++;
    return "%PDF-1.4\nsynthetic test fixture: " . $quote['number'] . "\n%%EOF\n";
};
$mailer = static function ($email, $subject, $text, $attachments, $html) use (&$sent, &$pdfHashes): bool {
    $sent[] = $email;
    expect_quote($html === null && count($attachments) === 1 && $attachments[0]['mime'] === 'application/pdf', 'PDF attachment only');
    expect_quote(strpos($text, 'V03-TEST') !== false && strpos($text, 'לאישור') !== false, 'Resident approval requested with exact reference');
    $pdfHashes[] = hash_file('sha256', $attachments[0]['path']);
    return $email !== 'arik@i-feel.co.il';
};
$loader = static function ($r) { return $r; };
$changed = static function ($r) { $r['email'] = 'changed@example.invalid'; return $r; };
rejects_quote(static function () use ($q, $oren, $mailer, $loader, $fakePdf, $team) { portal_upgrade_send($q['id'], $oren, $mailer, $loader, $fakePdf, $team); });
expect_quote($sent === [] && $rendererCalls === 0, 'Forbidden sender reaches neither the renderer nor mail');
rejects_quote(static function () use ($q, $tech, $mailer, $changed, $fakePdf, $team) { portal_upgrade_send($q['id'], $tech, $mailer, $changed, $fakePdf, $team); });
expect_quote($sent === [] && $rendererCalls === 0, 'Changed resident blocks rendering and all sends');
rejects_quote(static function () use ($q, $tech, $mailer, $loader, $team) {
    portal_upgrade_send($q['id'], $tech, $mailer, $loader, static function () { return '<html>not a PDF</html>'; }, $team);
});
expect_quote($sent === [] && empty(portal_upgrade_load($q['id'], $tech)['send_started_at']), 'A render failure does not reserve or send');
$result = portal_upgrade_send($q['id'], $tech, $mailer, $loader, $fakePdf, $team);
expect_quote($sent === ['test@example.invalid', 'arik@i-feel.co.il', $tech['email']], 'Exactly resident, one Arik copy and the technician; no Oren');
expect_quote($rendererCalls === 1 && count(array_unique($pdfHashes)) === 1 && $result['pdf_sha256'] === $pdfHashes[0], 'Render once and send identical PDF bytes');
expect_quote($result['status'] === 'delivery_review_required' && $result['deliveries']['arik@i-feel.co.il'] === 'failed', 'Per-recipient partial failure visible');
expect_quote($result['approved_by'] === $tech['email'], 'Recorded human sender, without manager approval');
rejects_quote(static function () use ($q, $tech, $mailer, $loader, $fakePdf, $team) { portal_upgrade_send($q['id'], $tech, $mailer, $loader, $fakePdf, $team); });
expect_quote(count($sent) === 3 && $rendererCalls === 1, 'Duplicate send blocked after partial failure');
rejects_quote(static function () use ($tech) { portal_upgrade_recipients('oren@i-feel.co.il', $tech['email']); });
expect_quote(portal_upgrade_work_type('scene_only', portal_upgrade_calculate([], '1', 'standard', false)) === 'scene_only', 'Scene selector accepts labor only');
rejects_quote(static function () use ($p) { portal_upgrade_work_type('scene_only', $p); });
rejects_quote(static function () { portal_upgrade_work_type('ac_ir', portal_upgrade_calculate([], '1', 'standard', false)); });
rejects_quote(static function () { portal_upgrade_work_type('glass_socket', portal_upgrade_calculate(['sensibo' => 1], '1', 'standard', false)); });
$local = portal_upgrade_pdf_html($q);
expect_quote(strpos($local, $root . '/public/shviro-ganei-tikva/assets/sku/glass-2b.jpg') !== false, 'Local exact product photo is part of the PDF HTML');
expect_quote(strpos($local, 'src="https:') === false, 'PDF renderer does not fetch remote images');
$vendor = (string) getenv('IFEEL_UPGRADE_TEST_VENDOR');
if ($vendor !== '') {
    $runtime = portal_storage_root() . '/upgrade-pdf';
    portal_ensure_directory($runtime);
    expect_quote(symlink($vendor, $runtime . '/vendor'), 'Install synthetic private runtime');
    $scene = $q;
    $scene['pricing'] = portal_upgrade_calculate([], '2', 'contract_scenes', true);
    $scene['scope'] = 'שינוי תרחישי יציאה ולילה';
    $equipment = $q;
    $equipment['scope'] = 'התקנה והגדרת תרחישים בהתאם לבקשת הדייר';
    foreach (['equipment' => $equipment, 'scenes' => $scene] as $name => $sample) {
        $sample['resident']['name'] = 'דייר לדוגמה';
        $sample['resident']['project_title'] = 'פרויקט לדוגמה';
        $actual = portal_upgrade_render_pdf($sample);
        expect_quote(substr($actual, 0, 5) === '%PDF-' && strlen($actual) > 10000, 'Real local PDF ' . $name);
        $output = (string) getenv('IFEEL_UPGRADE_TEST_OUTPUT');
        if ($output !== '') { file_put_contents($output . '/' . $name . '.pdf', $actual); }
    }
}
rejects_quote(static function () { portal_upgrade_file('../other'); });
$_SESSION['portal_csrf'] = 'test-known-token'; $_POST['csrf'] = 'wrong';
rejects_quote(static function () use ($arik) { portal_upgrade_handle_post($arik); });
echo "Upgrade quote pricing, images, access, approval, revalidation, duplicate and partial-send checks passed.\n";
