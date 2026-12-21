<?php
declare(strict_types=1);
$root = dirname(__DIR__, 2);
define('EXPENSE_PORTAL_STORAGE_PATH', (getenv('IFEEL_UPGRADE_TEST_STORAGE') ?: sys_get_temp_dir()) . '/ifeel-upgrade-test-' . bin2hex(random_bytes(8)));
$_SERVER['HTTP_HOST'] = 'localhost'; $_SERVER['DOCUMENT_ROOT'] = $root . '/public';
$_SERVER['SCRIPT_NAME'] = '/staff-expenses/index.php';
require $root . '/public/staff-expenses/_bootstrap.php';
require $root . '/public/staff-expenses/_email_auth.php';
require $root . '/public/staff-expenses/_upgrade_quotes.php';
function expect_quote(bool $value, string $message): void { if (!$value) { throw new RuntimeException($message); } }
function rejects_quote(callable $fn): void { $thrown = false; try { $fn(); } catch (Throwable $e) { $thrown = true; } expect_quote($thrown, 'Expected rejection'); }
$oren = ['email' => 'oren@i-feel.co.il']; $arik = ['email' => 'arik@i-feel.co.il'];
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
expect_quote(portal_upgrade_actor_allowed($tech, $team) && !portal_upgrade_can_send($tech, $team) && portal_upgrade_can_send($arik, $team), 'Active team technician can request, only Arik sends');
expect_quote(!portal_upgrade_can_send($oren, $team) && !portal_upgrade_can_send(['role' => 'admin'], $team), 'No owner involvement or role-only authority');
foreach (['disabled', 'guest', 'tech', 'someone', 'support'] as $name) {
    expect_quote(!portal_upgrade_can_send(['email' => $name . '@i-feel.co.il'], $team), 'Non-active, guest, shared or unrelated identity cannot send');
}
expect_quote(!portal_upgrade_can_send($tech, static function () { throw new RuntimeException('scope missing'); }), 'Teams API outage fails closed');
$q = ['id' => bin2hex(random_bytes(16)), 'number' => 'V03-TEST', 'created_by' => $tech['email'], 'created_at' => gmdate('c'), 'pricing' => $p, 'scope' => '<script>bad</script>', 'resident' => ['project_id' => 'group', 'item_id' => '123', 'name' => '<Test>', 'email' => 'test@example.invalid', 'apartment' => '1', 'project_title' => 'Test project']];
$q['workflow'] = 'arik_v1'; $q['status'] = 'internal_request';
portal_json_write(portal_upgrade_file($q['id']), $q);
$priced = ['pricing' => $p, 'scope' => $q['scope'], 'baseline' => ''];
rejects_quote(static function () use ($tech, $q, $priced) { portal_upgrade_manage($q['id'], $tech, 'upgrade_price', $priced); });
rejects_quote(static function () use ($q, $arik) { portal_upgrade_manage($q['id'], $arik, 'upgrade_payment_confirmed', ['reference' => 'DUMMY-PAID']); });
$q = portal_upgrade_manage($q['id'], $arik, 'upgrade_price', $priced);
$revision = $q['pricing_revision'];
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
    return true;
};
$loader = static function ($r) { return $r; };
$changed = static function ($r) { $r['email'] = 'changed@example.invalid'; return $r; };
rejects_quote(static function () use ($q, $oren, $mailer, $loader, $fakePdf, $team, $revision) { portal_upgrade_send($q['id'], $oren, $mailer, $loader, $fakePdf, $team, $revision); });
rejects_quote(static function () use ($q, $tech, $mailer, $loader, $fakePdf, $team, $revision) { portal_upgrade_send($q['id'], $tech, $mailer, $loader, $fakePdf, $team, $revision); });
expect_quote($sent === [] && $rendererCalls === 0, 'Forbidden senders reach neither renderer nor mail');
rejects_quote(static function () use ($q, $arik, $mailer, $changed, $fakePdf, $team, $revision) { portal_upgrade_send($q['id'], $arik, $mailer, $changed, $fakePdf, $team, $revision); });
rejects_quote(static function () use ($q, $arik, $mailer, $loader, $fakePdf, $team) { portal_upgrade_send($q['id'], $arik, $mailer, $loader, $fakePdf, $team, 'stale'); });
expect_quote($sent === [] && $rendererCalls === 0, 'Changed resident or stale review blocks rendering and all sends');
rejects_quote(static function () use ($q, $arik, $mailer, $loader, $team, $revision) {
    portal_upgrade_send($q['id'], $arik, $mailer, $loader, static function () { return '<html>not a PDF</html>'; }, $team, $revision);
});
expect_quote($sent === [] && empty(portal_upgrade_load($q['id'], $tech)['send_started_at']), 'Render failure does not reserve or send');
$result = portal_upgrade_send($q['id'], $arik, $mailer, $loader, $fakePdf, $team, $revision);
expect_quote($sent === ['test@example.invalid', 'arik@i-feel.co.il'], 'Customer and Arik receive the same PDF; no technician or founder copy');
expect_quote($pdfHashes[0] === $pdfHashes[1], 'Customer and Arik attachments match');
expect_quote($rendererCalls === 1 && $result['pdf_sha256'] === $pdfHashes[0], 'Render once and send exact bytes');
expect_quote($result['status'] === 'submitted_to_mail' && $result['sent_by'] === $arik['email'], 'Arik sent, approval still pending');
rejects_quote(static function () use ($q, $arik, $mailer, $loader, $fakePdf, $team, $revision) { portal_upgrade_send($q['id'], $arik, $mailer, $loader, $fakePdf, $team, $revision); });
expect_quote(count($sent) === 2 && $rendererCalls === 1, 'Duplicate send blocked');
rejects_quote(static function () use ($tech) { portal_upgrade_recipients('oren@i-feel.co.il', $tech['email']); });
rejects_quote(static function () use ($q, $arik) { portal_upgrade_manage($q['id'], $arik, 'upgrade_payment_confirmed', ['reference' => 'DUMMY-PAID']); });
rejects_quote(static function () use ($q, $tech) { portal_upgrade_manage($q['id'], $tech, 'upgrade_customer_approved', ['reference' => 'DUMMY-APPROVAL']); });
$approved = portal_upgrade_manage($q['id'], $arik, 'upgrade_customer_approved', ['reference' => 'DUMMY-APPROVAL']);
expect_quote($approved['status'] === 'customer_approved' && !isset($approved['payment_confirmed_at']), 'Approval alone does not permit work/accrual');
rejects_quote(static function () use ($q, $tech) { portal_upgrade_manage($q['id'], $tech, 'upgrade_payment_confirmed', ['reference' => 'DUMMY-PAID']); });
rejects_quote(static function () use ($q, $arik) { portal_upgrade_manage($q['id'], $arik, 'upgrade_payment_confirmed', ['reference' => '']); });
putenv('IFEEL_UPGRADE_COMMISSION_APPROVED_EFFECTIVE_MONTH=' . portal_upgrade_local_month());
$paid = portal_upgrade_manage($q['id'], $arik, 'upgrade_payment_confirmed', ['reference' => 'DUMMY-PAID']);
expect_quote($paid['status'] === 'payment_confirmed' && $paid['commission']['cents'] === 27200, 'Only confirmed paid accrues the product commission; other labor excluded');
expect_quote($paid['commission']['phase'] === 'pilot' && $paid['commission']['pilot_tracking_only'] === true, 'First effective confirmed month is tracking only');
expect_quote(portal_upgrade_ledger([$paid], $tech, $paid['payment_month'])['pilot_cents'] === 27200, 'Technician sees pilot-only amount');
expect_quote(portal_upgrade_ledger([$paid], $arik, $paid['payment_month'], true)['pilot_count'] === 1, 'Named Arik sees pilot aggregate');
expect_quote(portal_upgrade_ledger([$paid], ['email' => 'other@i-feel.co.il'], $paid['payment_month'], true)['pilot_count'] === 0, 'Other users cannot request team aggregation');
expect_quote(portal_upgrade_local_month(strtotime('2026-12-31T21:59:59+00:00')) === '2026-12', 'Jerusalem December through 21:59 UTC');
expect_quote(portal_upgrade_local_month(strtotime('2026-12-31T22:00:00+00:00')) === '2027-01', 'Jerusalem January begins at 22:00 UTC');
expect_quote(portal_upgrade_month_phase('2026-12', '2027-01') === 'prelaunch', 'Prelaunch does not accrue');
expect_quote(portal_upgrade_month_phase('2027-01', '2027-01') === 'pilot' && portal_upgrade_month_phase('2027-02', '2027-01') === 'standard', 'Only first configured month is pilot');
expect_quote($paid === portal_upgrade_manage($q['id'], $arik, 'upgrade_payment_confirmed', ['reference' => 'DUMMY-SECOND']), 'Repeat confirm does not edit or add a commission');
expect_quote(portal_upgrade_ledger([$approved], $tech, $paid['payment_month'])['cents'] === 0, 'Approval never displayed as earned');
expect_quote(portal_upgrade_ledger([$paid], $tech, $paid['payment_month'])['items'] === [$q['id'] => 27200], 'Personal monthly ledger includes only earned own item');
expect_quote(portal_upgrade_ledger([$paid], ['email' => 'other@i-feel.co.il'], $paid['payment_month'])['items'] === [], 'Other tech cannot see the commission');
$example = ['commission_lines' => [['category' => 'scene_change', 'cents' => 40000], ['category' => 'product', 'cents' => 50000], ['category' => 'glass_frame', 'cents' => 20000]]];
expect_quote(portal_upgrade_commission($example, $paid['payment_month'])['cents'] === 18000, 'Synthetic 25%, 10%, 15% example = 180 ILS');
$oneButton = portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, 'Living North | 1');
$oneSwitch = portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, '', 'Living North');
expect_quote($oneButton['net_cents'] === 5000 && $oneButton['total_cents'] === 5900, 'One programmed button = 50 ILS ex VAT');
expect_quote($oneSwitch['net_cents'] === 20000 && $oneSwitch['total_cents'] === 23600, 'One whole switch = 200 ILS ex VAT');
rejects_quote(static function () { portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, 'Living North | 1', 'living-north'); });
rejects_quote(static function () { portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, "Living North | 1\nLIVING NORTH | 2"); });
rejects_quote(static function () { portal_upgrade_calculate([], '1', 'standard', false, '0', 0, 0, 'hall | 1'); });
rejects_quote(static function () { portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, 'hall | 0'); });
$sceneQ = $q; $sceneQ['id'] = bin2hex(random_bytes(16)); $sceneQ['status'] = 'internal_request';
portal_json_write(portal_upgrade_file($sceneQ['id']), $sceneQ);
$scenePending = ['pricing' => portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 20, 'Kitchen | 1', 'Hall'), 'scope' => 'Synthetic scenes', 'baseline' => ''];
rejects_quote(static function () use ($sceneQ, $arik, $scenePending) { portal_upgrade_manage($sceneQ['id'], $arik, 'upgrade_price', $scenePending); });
$scenePending['baseline'] = 'SYNTHETIC CONTRACTOR BASELINE';
$scenePriced = portal_upgrade_manage($sceneQ['id'], $arik, 'upgrade_price', $scenePending);
$commission = portal_upgrade_commission($scenePriced, $paid['payment_month']);
expect_quote($commission['details'][0]['basis_cents'] === 4000 && $commission['details'][0]['cents'] === 1000, 'Discounted programmed button: 40 ILS net x 25% = 10 ILS');
expect_quote($commission['details'][1]['basis_cents'] === 16000 && $commission['details'][1]['cents'] === 4000, 'Discounted whole switch: 160 ILS net x 25% = 40 ILS');
expect_quote($commission['cents'] === 5000, 'Two distinct paid scene lines accrue 50 ILS');
$alarmBasic = portal_upgrade_calculate(['alarm_basic' => 1], '0', 'standard', false);
expect_quote($alarmBasic['net_cents'] === 300000 && $alarmBasic['total_cents'] === 354000, 'Basic wireless alarm is 3,000 ILS before VAT');
$alarmPriced = $scenePending;
$alarmPriced['pricing'] = $alarmBasic;
$alarmQuote = portal_upgrade_manage($sceneQ['id'], $arik, 'upgrade_price', $alarmPriced);
expect_quote(portal_upgrade_commission($alarmQuote, $paid['payment_month'])['cents'] === 30000, 'Wireless alarm commission is 10% of its ex-VAT amount');
$gp9Quote = $scenePending;
$gp9Quote['pricing'] = portal_upgrade_calculate(['gp9' => 1], '0', 'standard', false);
$gp9 = portal_upgrade_manage($sceneQ['id'], $arik, 'upgrade_price', $gp9Quote);
expect_quote($gp9['pricing']['net_cents'] === 125000 && portal_upgrade_commission($gp9, $paid['payment_month'])['cents'] === 18750, 'GP9 is 1,250 ILS before VAT and commission is 15%');
$controller = $scenePending;
$controller['pricing'] = portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, '', '', '1');
$controllerPriced = portal_upgrade_manage($sceneQ['id'], $arik, 'upgrade_price', $controller);
expect_quote($controllerPriced['pricing']['net_cents'] === 39800 && portal_upgrade_commission($controllerPriced, $paid['payment_month'])['cents'] === 7960, 'Controller without verified agreement defaults to 398 ILS per hour; commission 79.60 ILS');
$controller['pricing'] = portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, '', '', '1', true);
$controllerPriced = portal_upgrade_manage($sceneQ['id'], $arik, 'upgrade_price', $controller);
expect_quote($controllerPriced['pricing']['net_cents'] === 25000 && portal_upgrade_commission($controllerPriced, $paid['payment_month'])['cents'] === 5000, 'Verified agreement: 250 ILS per hour before VAT; commission 50 ILS');
$controller['pricing'] = portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 20, '', '', '2', true);
$controllerPriced = portal_upgrade_manage($sceneQ['id'], $arik, 'upgrade_price', $controller);
expect_quote($controllerPriced['pricing']['net_cents'] === 40000 && portal_upgrade_commission($controllerPriced, $paid['payment_month'])['cents'] === 8000, 'Two verified-agreement controller hours after 20% discount yield 80 ILS commission');
rejects_quote(static function () { portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, 'One | 1', '', '1'); });
rejects_quote(static function () { portal_upgrade_calculate([], '1', 'standard', false, '0', 0, 0, '', '', '1'); });
$remote = ['pricing' => portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, '', '', '0', false, true), 'scope' => 'התערבות סינתטית מרחוק', 'baseline' => ''];
$remotePriced = portal_upgrade_manage($sceneQ['id'], $arik, 'upgrade_price', $remote);
expect_quote($remotePriced['pricing']['net_cents'] === 25000 && $remotePriced['pricing']['total_cents'] === 29500, 'Standalone remote intervention = 250 ILS ex VAT');
$remoteEarned = portal_upgrade_commission($remotePriced, $paid['payment_month']);
expect_quote($remoteEarned['details'][0]['category'] === 'remote_programming' && $remoteEarned['cents'] === 2500, 'Remote earns 10%, not controller 20%');
expect_quote(strpos(portal_upgrade_document($remotePriced), 'תכנות מרחוק — התערבות אחת') !== false, 'Remote intervention is shown as its own service on PDF');
$remote['pricing'] = portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 20, '', '', '0', false, true);
$remotePriced = portal_upgrade_manage($sceneQ['id'], $arik, 'upgrade_price', $remote);
expect_quote(portal_upgrade_commission($remotePriced, $paid['payment_month'])['cents'] === 2000, 'Discounted 200 ILS remote intervention earns 20 ILS');
rejects_quote(static function () { portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, '', '', '1', true, true); });
rejects_quote(static function () { portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, 'hall | 1', '', '0', false, true); });
rejects_quote(static function () { portal_upgrade_calculate([], '1', 'standard', false, '0', 0, 0, '', '', '0', false, true); });
rejects_quote(static function () { portal_upgrade_calculate(['gp9' => 1], '0', 'standard', false, '0', 0, 0, '', '', '0', false, true); });
expect_quote(portal_upgrade_commission($example, '2000-01') === null, 'No commission before configured effective month');
putenv('IFEEL_UPGRADE_COMMISSION_APPROVED_EFFECTIVE_MONTH=2000-01');
expect_quote(portal_upgrade_commission($example, $paid['payment_month'])['phase'] === 'standard', 'Later month commission is not marked pilot');
expect_quote($paid === portal_upgrade_manage($q['id'], $arik, 'upgrade_payment_confirmed', ['reference' => 'DUMMY-RECLASSIFY']), 'Pilot snapshot cannot become regular commission by changing config or re-clicking');
putenv('IFEEL_UPGRADE_COMMISSION_APPROVED_EFFECTIVE_MONTH');
expect_quote(portal_upgrade_commission($example, $paid['payment_month']) === null, 'Missing effective month fails closed');
$discount = portal_upgrade_calculate(['socket1' => 1], '0', 'standard', false, '0', 0, 20);
expect_quote($discount['lines'][0]['total_cents'] === 14000 && $discount['vat_cents'] === 2520, 'Discount taken from line before VAT');
$split = portal_upgrade_calculate(['socket1' => 1], '1', 'standard', false, '1', 10000);
expect_quote($split['lines'][0]['id'] === 'socket1' && $split['lines'][1]['id'] === 'frame', 'Bundled socket and explicitly separate frame are distinct rows');
rejects_quote(static function () { portal_upgrade_calculate(['frame' => 1], '1', 'standard', false); });
$local = portal_upgrade_pdf_html($q);
expect_quote(strpos(str_replace('\\', '/', $local), str_replace('\\', '/', $root) . '/public/shviro-ganei-tikva/assets/sku/glass-2b.jpg') !== false, 'Local exact product photo is part of the PDF HTML');
expect_quote(strpos($local, 'src="https:') === false, 'PDF renderer does not fetch remote images');
$vendor = (string) getenv('IFEEL_UPGRADE_TEST_VENDOR');
if ($vendor !== '') {
    $runtime = portal_storage_root() . '/upgrade-pdf';
    portal_ensure_directory($runtime);
    if (DIRECTORY_SEPARATOR === '\\') {
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($vendor, FilesystemIterator::SKIP_DOTS)) as $file) {
            if (!$file->isFile()) { continue; }
            $target = $runtime . '/vendor/' . substr($file->getPathname(), strlen($vendor) + 1);
            portal_ensure_directory(dirname($target));
            expect_quote(copy($file->getPathname(), $target), 'Copy private Windows test dependency');
        }
    } else { expect_quote(symlink($vendor, $runtime . '/vendor'), 'Install synthetic private runtime'); }
    $scene = $q;
    $scene['pricing'] = portal_upgrade_calculate([], '0', 'standard', false, '0', 0, 0, 'כניסה | 1', 'סלון');
    expect_quote(strpos(portal_upgrade_document($scene), 'תכנות מפסק שלם') !== false, 'Billed scene lines are in customer PDF');
    $scene['scope'] = 'שינוי תרחישי יציאה ולילה';
    $equipment = $q;
    $equipment['scope'] = 'התקנה והגדרת תרחישים בהתאם לבקשת הדייר';
    foreach (['equipment' => $equipment, 'scenes' => $scene, 'remote' => $remotePriced] as $name => $sample) {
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
