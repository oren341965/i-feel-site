<?php
declare(strict_types=1);

function portal_upgrade_runtime_manifest(string $bundleDirectory = __DIR__): array
{
    $file = $bundleDirectory . '/_upgrade-runtime.json';
    $manifest = is_readable($file) ? json_decode((string) file_get_contents($file), true) : null;
    if (!is_array($manifest) || !preg_match('/^[a-f0-9]{64}$/D', (string) ($manifest['sha256'] ?? ''))) {
        throw new RuntimeException('חבילת PDF מאומתת אינה זמינה.');
    }
    return $manifest;
}

function portal_upgrade_runtime_autoload(): string
{
    $root = portal_storage_root() . '/upgrade-pdf';
    // Retain support for explicitly provisioned private runtimes and CI fixtures.
    if (is_file($root . '/vendor/autoload.php')) { return $root . '/vendor/autoload.php'; }
    $manifest = portal_upgrade_runtime_manifest();
    return $root . '/releases/' . $manifest['sha256'] . '/vendor/autoload.php';
}

function portal_upgrade_runtime_ready(): bool
{
    try {
        return extension_loaded('mbstring') && extension_loaded('gd') && is_readable(portal_upgrade_runtime_autoload())
            && is_file(portal_storage_root() . '/upgrade-pdf/activation.json');
    } catch (Throwable $error) { return false; }
}

function portal_upgrade_install_runtime(string $bundleDirectory = __DIR__): void
{
    if (!extension_loaded('mbstring') || !extension_loaded('gd') || !class_exists('PharData')) {
        throw new RuntimeException('חסרות הרחבות PDF בשרת.');
    }
    $manifest = portal_upgrade_runtime_manifest($bundleDirectory);
    $root = portal_storage_root() . '/upgrade-pdf';
    portal_ensure_directory($root);
    $lock = fopen($root . '/install.lock', 'c');
    if ($lock === false || !flock($lock, LOCK_EX)) { throw new RuntimeException('התקנת PDF בטיפול.'); }
    try {
        $destination = $root . '/releases/' . $manifest['sha256'];
        if (!is_file($destination . '/installed.json')) {
            $package = $bundleDirectory . '/_upgrade-runtime.tar';
            if (!is_file($package) || !hash_equals($manifest['sha256'], (string) hash_file('sha256', $package))) {
                throw new RuntimeException('חבילת PDF אינה תואמת לפריסה.');
            }
            $archive = new PharData($package);
            $prefix = 'phar://' . str_replace('\\', '/', $package) . '/';
            foreach (new RecursiveIteratorIterator($archive) as $entry) {
                $path = str_replace('\\', '/', $entry->getPathname());
                if (strpos($path, $prefix) !== 0) { throw new RuntimeException('נתיב חבילה אינו תקין.'); }
                $relative = substr($path, strlen($prefix));
                if ($entry->isLink() || preg_match('~(^|/)\.\.(/|$)~', $relative)
                    || (strpos($relative, 'vendor/') !== 0 && !in_array($relative, ['composer.json', 'composer.lock'], true))) {
                    throw new RuntimeException('תוכן חבילה אינו מורשה.');
                }
            }
            portal_ensure_directory($destination);
            $archive->extractTo($destination, null, true);
            if (!is_file($destination . '/vendor/autoload.php')) { throw new RuntimeException('התקנת PDF אינה מלאה.'); }
            portal_json_write($destination . '/installed.json', ['sha256' => $manifest['sha256'], 'installed_at' => gmdate('c')]);
        }
        $activation = $root . '/activation.json';
        if (!is_file($activation)) {
            portal_json_write($activation, ['activated_at' => gmdate('c'), 'effective_month' => portal_upgrade_local_month(), 'approval' => 'Oren authorized PR 748 activation 2026-12-04']);
        }
    } finally { flock($lock, LOCK_UN); fclose($lock); }
}
