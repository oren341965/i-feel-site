<?php
declare(strict_types=1);
// CI only: bind the audited tar package to its exact digest. No runtime downloads.
$output = $argv[1];
$archivePath = $output . '/_upgrade-runtime.tar';
if (!is_file($archivePath) || filesize($archivePath) < 10000) { throw new RuntimeException('Missing runtime archive'); }
file_put_contents($output . '/_upgrade-runtime.json', json_encode(['sha256' => hash_file('sha256', $archivePath), 'mpdf' => '8.3.2'], JSON_THROW_ON_ERROR));
