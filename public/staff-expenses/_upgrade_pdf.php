<?php
declare(strict_types=1);
require_once __DIR__ . '/_upgrade_runtime.php';

function portal_upgrade_pdf_html(array $quote): string
{
    $public = realpath(dirname(__DIR__));
    if ($public === false) { throw new RuntimeException('נתיב תמונות הקטלוג אינו זמין.'); }
    $paths = ['/assets/ifeel-logo.png', '/gp9/assets/gp9-interior-wall.jpg'];
    foreach (portal_upgrade_catalog() as $item) { $paths[] = $item['image']; }
    // The HTML is our own escaped template, with no user-supplied CSS, resources or markup.
    $html = preg_replace_callback('/\bsrc="([^"]+)"/u', static function (array $match) use ($paths, $public): string {
        $asset = html_entity_decode($match[1], ENT_QUOTES, 'UTF-8');
        if (!in_array($asset, $paths, true)) {
            throw new RuntimeException('בהצעה יש מקור תמונה לא מורשה.');
        }
        $path = realpath($public . $asset);
        if ($path === false || strpos($path, $public . DIRECTORY_SEPARATOR) !== 0 || !is_readable($path) || !is_file($path)) {
            throw new RuntimeException('חסרה תמונת מוצר מקומית. ההצעה לא נשלחה.');
        }
        return 'src="' . portal_h($path) . '"';
    }, portal_upgrade_document($quote));
    if ($html === null || $html === '') { throw new RuntimeException('לא ניתן להכין את מסמך ההצעה.'); }
    return '<!doctype html><html lang="he" dir="rtl"><head><meta charset="UTF-8">'
        . '<style>body,article,table{font-family:dejavusans,sans-serif} table{border-collapse:collapse} '
        . 'tr,section{page-break-inside:avoid} a{color:#165c64} h1,h2,h3{color:#183c43}</style></head><body>'
        . $html . '</body></html>';
}

function portal_upgrade_render_pdf(array $quote): string
{
    $runtime = portal_storage_root() . DIRECTORY_SEPARATOR . 'upgrade-pdf';
    $autoload = portal_upgrade_runtime_autoload();
    // Never load an autoloader selected by a request or from the public web directory.
    if (!is_readable($autoload) || !extension_loaded('mbstring') || !extension_loaded('gd')) {
        throw new RuntimeException('מנוע PDF מקומי לא הוגדר. ההצעה לא נשלחה.');
    }
    require_once $autoload;
    if (!class_exists(\Mpdf\Mpdf::class)) { throw new RuntimeException('מנוע PDF מקומי אינו זמין.'); }
    $temp = $runtime . DIRECTORY_SEPARATOR . 'tmp';
    portal_ensure_directory($temp);
    $mpdf = new \Mpdf\Mpdf(['mode' => 'utf-8', 'format' => 'A4', 'default_font' => 'dejavusans', 'tempDir' => $temp]);
    $mpdf->SetDirectionality('rtl');
    $mpdf->SetTitle('I FEEL | ' . $quote['number']);
    $mpdf->WriteHTML(portal_upgrade_pdf_html($quote));
    return $mpdf->Output('', 'S');
}

function portal_upgrade_create_pdf(array $quote, ?callable $renderer = null): array
{
    try {
        $pdf = $renderer !== null ? $renderer($quote) : portal_upgrade_render_pdf($quote);
    } catch (Throwable $error) {
        // Do not expose filesystem paths or renderer exceptions (which may contain customer content).
        throw new RuntimeException('לא ניתן ליצור את קובץ ה־PDF. ההצעה לא נשלחה.');
    }
    if (!is_string($pdf) || substr($pdf, 0, 5) !== '%PDF-' || strpos(substr($pdf, -64), '%%EOF') === false || strlen($pdf) > 8 * 1024 * 1024) {
        throw new RuntimeException('קובץ ה־PDF לא עבר אימות. ההצעה לא נשלחה.');
    }
    $file = portal_upgrade_file((string) $quote['id']) . '.pdf';
    $temp = tempnam(dirname($file), 'upgrade-pdf-');
    if ($temp === false) { throw new RuntimeException('לא ניתן לשמור את ההצעה. היא לא נשלחה.'); }
    try {
        if (!chmod($temp, 0600) || file_put_contents($temp, $pdf, LOCK_EX) !== strlen($pdf) || !rename($temp, $file)) {
            throw new RuntimeException('לא ניתן לשמור את ההצעה. היא לא נשלחה.');
        }
    } finally {
        if (is_file($temp)) { @unlink($temp); }
    }
    return ['path' => $file, 'name' => 'IFEEL-' . preg_replace('/[^A-Z0-9-]/', '', $quote['number']) . '.pdf',
        'mime' => 'application/pdf', 'size' => strlen($pdf), 'sha256' => hash('sha256', $pdf)];
}
