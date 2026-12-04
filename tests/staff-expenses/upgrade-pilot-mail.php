<?php
declare(strict_types=1);

// Exercise the real attachment renderer and PHP mail transport in CI only.
// The runner uses a local sendmail sink with no network or real recipients.
$root = dirname(__DIR__, 2);
$fixture = (string) getenv('IFEEL_UPGRADE_MAIL_FIXTURE');
$vendor = (string) getenv('IFEEL_UPGRADE_TEST_VENDOR');
if (PHP_SAPI !== 'cli' || $fixture === '' || $vendor === '' ||
    ini_get('sendmail_path') !== $fixture . '/capture-sendmail' ||
    !is_executable($fixture . '/capture-sendmail') ||
    is_file($fixture . '/received.eml')) {
    throw new RuntimeException('An empty private mail fixture and local sendmail capture are required.');
}
define('EXPENSE_PORTAL_STORAGE_PATH', $fixture . '/storage');
define('EXPENSE_PORTAL_MAIL_TRANSPORT', 'mail');
define('EXPENSE_PORTAL_FROM_EMAIL', 'pilot-sender@i-feel.co.il');
$_SERVER['HTTP_HOST'] = 'localhost';
$_SERVER['DOCUMENT_ROOT'] = $root . '/public';
$_SERVER['SCRIPT_NAME'] = '/staff-expenses/index.php';
require $root . '/public/staff-expenses/_bootstrap.php';
require $root . '/public/staff-expenses/_email_auth.php';
require $root . '/public/staff-expenses/_upgrade_quotes.php';
function pilot_assert(bool $condition, string $message): void {
    if (!$condition) { throw new RuntimeException($message); }
}

$tech = ['email' => 'installer-pilot@i-feel.co.il'];
$arik = ['email' => 'arik@i-feel.co.il'];
$recipient = 'resident-pilot@example.invalid';
$team = static function () use ($tech): array {
    return ['data' => ['teams' => [['id' => '1461383', 'users' => [
        ['email' => $tech['email'], 'status' => 'ACTIVE', 'kind' => 'member'],
    ]]]]];
};
putenv('IFEEL_UPGRADE_PDF_SEND_ENABLED=1');
pilot_assert(portal_upgrade_actor_allowed($tech, $team), 'Recognize active individual technician account');
pilot_assert(!portal_upgrade_can_send($tech, $team), 'Technician cannot send a commercial proposal');
pilot_assert(!portal_upgrade_actor_allowed(['email' => 'other@i-feel.co.il'], $team), 'Reject other individual');

$runtime = portal_storage_root() . '/upgrade-pdf';
portal_ensure_directory($runtime);
pilot_assert(symlink($vendor, $runtime . '/vendor'), 'Install fixture PDF renderer');

$id = bin2hex(random_bytes(16));
$resident = ['project_id' => 'pilot-fixture', 'item_id' => '1', 'name' => 'דייר לדוגמה',
    'email' => $recipient, 'apartment' => '5', 'project_title' => 'פרויקט בדיקה'];
$q = ['id' => $id, 'number' => 'V03-PILOT-FIXTURE', 'created_at' => gmdate('c'),
    'created_by' => portal_upgrade_email($tech), 'resident' => $resident,
    'workflow' => 'arik_v1', 'status' => 'internal_request'];
portal_json_write(portal_upgrade_file($id), $q);
$pricing = portal_upgrade_calculate(['socket1' => 1], '0', 'standard', false, '1', 20000, 20, 'Kitchen | 1', 'Hall');
$priced = portal_upgrade_manage($id, $arik, 'upgrade_price', [
    'pricing' => $pricing, 'scope' => 'שדרוג לדוגמה, לא לביצוע', 'baseline' => 'תרחיש קבלן לדוגמה',
]);
pilot_assert($priced['created_by'] === $tech['email'], 'Pricing kept the original technician');
pilot_assert(!is_file($fixture . '/received.eml'), 'No premature mail before Arik sends');
$sent = portal_upgrade_send($id, $arik, null, static function (array $r): array { return $r; },
    null, $team, $priced['pricing_revision']);
pilot_assert($sent['status'] === 'submitted_to_mail' && $sent['sent_by'] === $arik['email'], 'Arik sent the proposal');
pilot_assert($sent['deliveries'] === [$recipient => 'accepted_by_transport', IFEEL_UPGRADE_ARIK => 'accepted_by_transport'], 'Resident and Arik copy accepted by isolated capture');
pilot_assert(is_file($fixture . '/received.eml'), 'Local test inbox received the MIME message');
file_put_contents($fixture . '/expected-sha.txt', $sent['pdf_sha256']);

$approved = portal_upgrade_manage($id, $arik, 'upgrade_customer_approved', ['reference' => 'Fixture resident approval']);
$month = portal_upgrade_local_month();
pilot_assert(portal_upgrade_ledger([$approved], $tech, $month)['cents'] === 0, 'Approval alone does not earn commission');
putenv('IFEEL_UPGRADE_COMMISSION_APPROVED_EFFECTIVE_MONTH=' . $month);
$paid = portal_upgrade_manage($id, $arik, 'upgrade_payment_confirmed', ['reference' => 'Fixture payment confirmation']);
$categories = [];
foreach ($paid['commission']['details'] as $line) {
    $categories[$line['category']] = ($categories[$line['category']] ?? 0) + $line['cents'];
}
ksort($categories);
pilot_assert($categories === ['glass_frame' => 2400, 'product' => 1400, 'scene_change' => 5000],
    'With 20% discount before VAT: equipment 14, frames 24, scenes 50');
$ownLedger = portal_upgrade_ledger([$paid], $tech, $month);
pilot_assert($ownLedger['pilot_cents'] === 8800 && ($ownLedger['cents'] - $ownLedger['pilot_cents']) === 0,
    '88 ILS entered assigned tech pilot ledger, separate from standard totals');
$otherLedger = portal_upgrade_ledger([$paid], ['email' => 'other@i-feel.co.il'], $month);
pilot_assert($otherLedger['pilot_cents'] === 0 && $otherLedger['cents'] === 0, 'No access to other tech earnings');
echo "Portal payment and real PDF attachment reached the isolated mail capture.\n";
