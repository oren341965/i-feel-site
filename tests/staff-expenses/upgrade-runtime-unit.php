<?php
declare(strict_types=1);
$root = dirname(__DIR__, 2);
define('EXPENSE_PORTAL_STORAGE_PATH', (getenv('IFEEL_UPGRADE_TEST_STORAGE') ?: sys_get_temp_dir()) . '/ifeel-runtime-test-' . bin2hex(random_bytes(6)));
$_SERVER['HTTP_HOST'] = 'localhost'; $_SERVER['SCRIPT_NAME'] = '/staff-expenses/index.php';
require $root . '/public/staff-expenses/_bootstrap.php';
require $root . '/public/staff-expenses/_email_auth.php';
require $root . '/public/staff-expenses/_upgrade_quotes.php';
function runtime_expect(bool $condition, string $message): void { if (!$condition) { throw new RuntimeException($message); } }
$bundle = realpath($argv[1]);
portal_upgrade_install_runtime($bundle);
$manifest = portal_upgrade_runtime_manifest($bundle);
$private = portal_storage_root() . '/upgrade-pdf';
$autoload = $private . '/releases/' . $manifest['sha256'] . '/vendor/autoload.php';
runtime_expect(is_file($autoload), 'Runtime is installed outside document root');
require $autoload;
runtime_expect(class_exists('Mpdf\\Mpdf'), 'Installed engine autoloads');
$activation = portal_json_read($private . '/activation.json');
portal_upgrade_install_runtime($bundle);
runtime_expect(portal_json_read($private . '/activation.json') === $activation, 'Repeated visits preserve activation time');
$q = ['created_by' => 'installer@i-feel.co.il', 'created_at' => $activation['activated_at'], 'commission_lines' => [['category' => 'product', 'cents' => 42500]]];
runtime_expect(portal_upgrade_commission($q, $activation['effective_month'])['cents'] === 4250, 'New technician requests accrue after activation');
runtime_expect(portal_upgrade_commission($q, $activation['effective_month'])['pilot_tracking_only'] === true, 'Activation month is tracking-only pilot');
$managerRequest = $q; $managerRequest['created_by'] = IFEEL_UPGRADE_ARIK;
runtime_expect(portal_upgrade_commission($managerRequest, $activation['effective_month']) === null, 'No manager self-commission');
$q['created_at'] = '2000-01-01T00:00:00Z';
runtime_expect(portal_upgrade_commission($q, $activation['effective_month']) === null, 'No retrospective commission');
$bad = portal_storage_root() . '/invalid-package'; portal_ensure_directory($bad);
file_put_contents($bad . '/_upgrade-runtime.tar', 'corrupt');
file_put_contents($bad . '/_upgrade-runtime.json', json_encode(['sha256' => str_repeat('a', 64)]));
$rejected = false;
try { portal_upgrade_install_runtime($bad); } catch (Throwable $error) { $rejected = true; }
runtime_expect($rejected, 'Mismatched runtime digest fails closed');
echo "Private runtime install, idempotency, activation and integrity checks passed.\n";
