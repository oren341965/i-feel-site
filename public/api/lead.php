<?php
declare(strict_types=1);

const DEFAULT_BOARD_ID = '2732725332';
const DEFAULT_FALLBACK_EMAIL = 'sales@i-feel.co.il';

require_once __DIR__ . '/enhanced-conversion-data.php';

function start_lead_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    session_name('ifeel_lead');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => true,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

// Server-local secrets (MONDAY_API_TOKEN etc.) live in config.php next to this
// file. It is uploaded straight to the server and never committed to git.
if (is_file(__DIR__ . '/config.php')) {
    require __DIR__ . '/config.php';
}

function field(string $key, int $max = 4000): string
{
    $value = $_POST[$key] ?? '';
    if (is_array($value)) {
        $value = implode(', ', $value);
    }

    $value = trim((string) $value);
    $value = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $value) ?? '';

    $length = function_exists('mb_strlen') ? mb_strlen($value, 'UTF-8') : strlen($value);
    if ($length > $max) {
        $value = function_exists('mb_substr') ? mb_substr($value, 0, $max, 'UTF-8') : substr($value, 0, $max);
    }

    return $value;
}

function redirect_back(string $status, ?string $proof = null): never
{
    // Landing pages pass redirect_to so the visitor stays on the page that converted.
    // Only local, slash-delimited paths are accepted; anything else falls back to /contactus/.
    $target = '/contactus/';
    $to = $_POST['redirect_to'] ?? '';
    if (is_string($to)
        && preg_match('#^/[A-Za-z0-9\-_/]*/$#', $to)
        && strpos($to, '//') === false) {
        $target = $to;
    }

    $query = ['lead' => $status];
    if ($proof !== null) {
        $query['conversion_proof'] = $proof;
    }

    $location = $target . '?' . http_build_query($query);
    header('Location: ' . $location, true, 303);
    exit;
}

function monday_request(string $query, array $variables, string $token): array
{
    $payload = json_encode([
        'query' => $query,
        'variables' => $variables,
    ], JSON_UNESCAPED_UNICODE);

    $ch = curl_init('https://api.monday.com/v2');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => [
            'Authorization: ' . $token,
            'Content-Type: application/json',
            'API-Version: 2025-01',
        ],
        CURLOPT_POSTFIELDS => $payload,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 12,
    ]);

    $body = curl_exec($ch);
    $error = curl_error($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($body === false || $error !== '') {
        throw new RuntimeException('Monday request failed: ' . $error);
    }

    $decoded = json_decode($body, true);
    if ($status >= 400 || !is_array($decoded) || isset($decoded['errors'])) {
        throw new RuntimeException('Monday API error: HTTP ' . $status . ' ' . $body);
    }

    return $decoded;
}

function attribution_source(array $marketing, string $referrer): string
{
    $utmSource = strtolower(trim((string) ($marketing['utm_source'] ?? '')));
    $utmMedium = strtolower(trim((string) ($marketing['utm_medium'] ?? '')));

    if (($marketing['gclid'] ?? '') !== ''
        || ($marketing['wbraid'] ?? '') !== ''
        || ($marketing['gbraid'] ?? '') !== '') {
        return 'Google Ads';
    }
    if (($marketing['fbclid'] ?? '') !== '') {
        return 'Meta / Facebook / Instagram';
    }
    if (($marketing['ttclid'] ?? '') !== '') {
        return 'TikTok';
    }

    if ($utmSource !== '') {
        $isPaid = strpos($utmMedium, 'cpc') !== false
            || strpos($utmMedium, 'ppc') !== false
            || strpos($utmMedium, 'paid') !== false;

        if (strpos($utmSource, 'google') !== false && $isPaid) {
            return 'Google Ads';
        }
        if (strpos($utmSource, 'facebook') !== false
            || strpos($utmSource, 'instagram') !== false
            || strpos($utmSource, 'meta') !== false) {
            return 'Meta / Facebook / Instagram';
        }
        if (strpos($utmSource, 'tiktok') !== false) {
            return 'TikTok';
        }
        if (strpos($utmSource, 'chatgpt') !== false || strpos($utmSource, 'openai') !== false) {
            return 'AI referral: ChatGPT';
        }
        if (strpos($utmSource, 'gemini') !== false || strpos($utmSource, 'bard') !== false) {
            return 'AI referral: Gemini';
        }
        if (strpos($utmSource, 'claude') !== false || strpos($utmSource, 'anthropic') !== false) {
            return 'AI referral: Claude';
        }
        if (strpos($utmSource, 'perplexity') !== false) {
            return 'AI referral: Perplexity';
        }
        if (strpos($utmSource, 'copilot') !== false) {
            return 'AI referral: Microsoft Copilot';
        }

        $label = 'Campaign: ' . $utmSource;
        if ($utmMedium !== '') {
            $label .= ' / ' . $utmMedium;
        }
        return $label;
    }

    $host = strtolower((string) (parse_url($referrer, PHP_URL_HOST) ?? ''));
    $host = preg_replace('/^www\./', '', $host) ?? $host;
    if ($host === '') {
        return 'Direct / unknown';
    }
    // AI answer engines must be checked before generic search domains. In
    // particular, gemini.google.com would otherwise be counted as Google
    // organic and the AI referral signal would be lost.
    if ($host === 'chatgpt.com' || $host === 'chat.openai.com' || $host === 'openai.com') {
        return 'AI referral: ChatGPT';
    }
    if ($host === 'gemini.google.com' || $host === 'bard.google.com') {
        return 'AI referral: Gemini';
    }
    if ($host === 'claude.ai' || $host === 'anthropic.com') {
        return 'AI referral: Claude';
    }
    if ($host === 'perplexity.ai') {
        return 'AI referral: Perplexity';
    }
    if ($host === 'copilot.microsoft.com' || $host === 'copilot.cloud.microsoft') {
        return 'AI referral: Microsoft Copilot';
    }
    if (strpos($host, 'google.') !== false) {
        return 'Google organic';
    }
    if (strpos($host, 'bing.com') !== false) {
        return 'Bing organic';
    }
    if (strpos($host, 'facebook.com') !== false || strpos($host, 'instagram.com') !== false) {
        return 'Facebook / Instagram referral';
    }
    if (strpos($host, 'youtube.com') !== false || strpos($host, 'youtu.be') !== false) {
        return 'YouTube referral';
    }
    return 'Referral: ' . $host;
}

function fallback_mail(array $lead, string $reason, array $marketing = []): bool
{
    $to = getenv('LEAD_FALLBACK_EMAIL') ?: DEFAULT_FALLBACK_EMAIL;
    $subject = 'Lead from i-feel website - ' . ($lead['name'] ?: 'unknown');
    $body = implode("\n", [
        !empty($lead['delivered_monday_item_id'])
            ? 'The lead was created in Monday; this email preserves details after an annotation failure. Do not create a duplicate item.'
            : 'A lead could not be sent to Monday, so it was routed by email.',
        'Reason: ' . $reason,
        '',
        'Name: ' . $lead['name'],
        'Phone: ' . $lead['phone'],
        'Email: ' . $lead['email'],
        'City / locality: ' . $lead['city'],
        'Lead type: ' . $lead['lead_type'],
        'How heard about us: ' . $lead['heard_from'],
        'Automatic source: ' . ($lead['automatic_source'] ?? 'Direct / unknown'),
        'Subject: ' . $lead['subject'],
        'Message:',
        $lead['message'],
        '',
        'Source page: ' . $lead['source_page'],
        'First entry page: ' . $lead['entry_page'],
        'First referrer: ' . $lead['first_referrer'],
        'Last referrer: ' . $lead['last_referrer'],
        'Last page: ' . $lead['last_page'],
        'Submitted at: ' . gmdate('c'),
        'IP: ' . ($_SERVER['REMOTE_ADDR'] ?? ''),
    ]);

    foreach ($marketing as $key => $value) {
        if ($value !== '') {
            $body .= "\n" . $key . ': ' . $value;
        }
    }

    $headers = [
        'From: i-feel Website <no-reply@i-feel.co.il>',
        'Content-Type: text/plain; charset=UTF-8',
    ];

    if ($lead['email'] !== '' && filter_var($lead['email'], FILTER_VALIDATE_EMAIL)) {
        $headers[] = 'Reply-To: ' . $lead['email'];
    }

    return mail($to, $subject, $body, implode("\r\n", $headers));
}

function landing_label(string $sourcePage, string $leadType): string
{
    $labels = [
        '/lp/structure-control/' => 'BMS',
        '/lp/smart-home-villa/' => 'וילה',
        '/lp/knx-smart-home/' => 'KNX',
        '/lp/dali/' => 'DALI',
        '/lp/smart-home/' => 'בית חכם',
    ];

    if (isset($labels[$sourcePage])) {
        return $labels[$sourcePage];
    }

    $fallback = trim($leadType);
    return $fallback !== '' ? $fallback : 'אתר';
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    echo 'Method not allowed';
    exit;
}

start_lead_session();

if (field('website', 200) !== '') {
    redirect_back('sent');
}

$lead = [
    'name' => field('name', 120),
    'phone' => field('phone', 80),
    'email' => field('email', 160),
    'city' => field('city', 160),
    'lead_type' => field('lead_type', 120),
    'heard_from' => field('heard_from', 200),
    'subject' => field('subject', 180),
    // A MELJAC quote carries every plate and engraving in a single lead.
    'message' => field('message', field('source_page', 300) === '/meljac/' && field('lead_type', 120) === 'MELJAC' ? 60000 : 4000),
    'source_page' => field('source_page', 300),
    'entry_page' => field('entry_page', 500),
    'first_referrer' => field('first_referrer', 500),
    'last_referrer' => field('last_referrer', 500),
    'last_page' => field('last_page', 500),
];

$marketing = [
    'utm_source' => field('utm_source', 200),
    'utm_medium' => field('utm_medium', 200),
    'utm_campaign' => field('utm_campaign', 200),
    'utm_term' => field('utm_term', 200),
    'utm_content' => field('utm_content', 200),
    'gclid' => field('gclid', 200),
    'wbraid' => field('wbraid', 200),
    'gbraid' => field('gbraid', 200),
    'fbclid' => field('fbclid', 200),
    'ttclid' => field('ttclid', 200),
];

if ($lead['name'] === ''
    || $lead['phone'] === ''
    || $lead['city'] === ''
    || $lead['lead_type'] === ''
    || $lead['heard_from'] === '') {
    redirect_back('missing');
}

if ($lead['email'] !== '' && !filter_var($lead['email'], FILTER_VALIDATE_EMAIL)) {
    redirect_back('bad-email');
}

$lead['automatic_source'] = attribution_source($marketing, $lead['first_referrer']);
$lead['automatic_last_source'] = attribution_source($marketing, $lead['last_referrer']);

$token = getenv('MONDAY_API_TOKEN') ?: '';
$boardId = getenv('MONDAY_BOARD_ID') ?: DEFAULT_BOARD_ID;
$groupId = getenv('MONDAY_GROUP_ID') ?: null;
$landingLabel = landing_label($lead['source_page'], $lead['lead_type']);
$itemName = trim($lead['name'] . ' | ' . $landingLabel);

$updateBody = implode("\n", [
    '**Lead from i-feel website**',
    '',
    '* Name: ' . $lead['name'],
    '* Phone: ' . $lead['phone'],
    '* Email: ' . ($lead['email'] ?: '-'),
    '* City / locality: ' . $lead['city'],
    '* Lead type: ' . $lead['lead_type'],
    '* Landing label: ' . $landingLabel,
    '* How heard about us: ' . $lead['heard_from'],
    '* Automatic source: ' . $lead['automatic_source'],
    '* Automatic last source: ' . $lead['automatic_last_source'],
    '* Subject: ' . ($lead['subject'] ?: '-'),
    '* Source page: ' . ($lead['source_page'] ?: '/contactus/'),
    '* First entry page: ' . ($lead['entry_page'] ?: '-'),
    '* First referrer: ' . ($lead['first_referrer'] ?: '-'),
    '* Last referrer: ' . ($lead['last_referrer'] ?: '-'),
    '* Last page: ' . ($lead['last_page'] ?: '-'),
    '* Submitted at: ' . gmdate('c'),
    '',
    '**Message**',
    $lead['lead_type'] === 'MELJAC' ? nl2br(htmlspecialchars($lead['message'], ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')) : ($lead['message'] ?: '-'),
]);

$marketingLines = [];
foreach ($marketing as $key => $value) {
    if ($value !== '') {
        $marketingLines[] = '* ' . $key . ': ' . $value;
    }
}
if ($marketingLines !== []) {
    $updateBody .= "\n\n**Marketing attribution**\n" . implode("\n", $marketingLines);
}

// Board 2732725332 requires phone + email column values on item creation.
// City and acquisition source are also kept in the durable structured lead record.
$requiredColumnValues = [
    'phone' => [
        'phone' => preg_replace('/\D+/', '', $lead['phone']) ?: '0',
        'countryShortName' => 'IL',
    ],
    '_____3' => [
        'email' => $lead['email'] !== '' ? $lead['email'] : 'no-reply@i-feel.co.il',
        'text' => $lead['email'] !== '' ? $lead['email'] : 'לא נמסר אימייל',
    ],
    'location7' => $lead['city'],
    'text_mm6s32m7' => 'דיווח: ' . $lead['heard_from'] . ' | אוטומטי: ' . $lead['automatic_source'],
];

$extraColumnValues = [
    'dropdown_mm3s443s' => ['ids' => [5]],       // מקור פנייה: אתר
    'color_mm3sddjy' => ['label' => 'ליד חדש'],  // סטטוס ליד
];
$utmColumnMap = [
    'utm_source' => 'short_textzqle0408',
    'utm_medium' => 'short_text99tuldfa',
    'utm_campaign' => 'short_text2l9c35ow',
    'gclid' => 'short_textr4lgm1qe',
    'fbclid' => 'short_textbvepdnis',
    'ttclid' => 'short_textbggao9rl',
];
foreach ($utmColumnMap as $key => $columnId) {
    if ($marketing[$key] !== '') {
        $extraColumnValues[$columnId] = $marketing[$key];
    }
}

try {
    if ($token === '') {
        throw new RuntimeException('MONDAY_API_TOKEN is not configured');
    }

    $createMutation = 'mutation ($boardId: ID!, $groupId: String, $itemName: String!, $columnValues: JSON) { create_item(board_id: $boardId, group_id: $groupId, item_name: $itemName, column_values: $columnValues) { id } }';
    $createVariables = [
        'boardId' => $boardId,
        'groupId' => $groupId,
        'itemName' => $itemName,
        'columnValues' => json_encode(array_merge($requiredColumnValues, $extraColumnValues), JSON_UNESCAPED_UNICODE),
    ];

    try {
        $createItem = monday_request($createMutation, $createVariables, $token);
    } catch (Throwable $createError) {
        // Extra columns may fail validation independently. Retry with the
        // durable required fields before giving up on Monday entirely.
        error_log('[i-feel lead form] full create failed, retrying minimal: ' . $createError->getMessage());
        $createVariables['columnValues'] = json_encode($requiredColumnValues, JSON_UNESCAPED_UNICODE);
        $createItem = monday_request($createMutation, $createVariables, $token);
    }

    $itemId = $createItem['data']['create_item']['id'] ?? null;
    if (!$itemId) {
        throw new RuntimeException('Monday item was not created');
    }

    // Opaque correlation ID: never expose contact details or the Monday item ID
    // to analytics. Reuse the existing update request; no new board columns.
    $conversionEventId = 'ifeel_' . bin2hex(random_bytes(16));
    $updateBody .= '<br>Measurement reference: ' . $conversionEventId;
    try {
        monday_request(
            'mutation ($itemId: ID!, $body: String!) { create_update(item_id: $itemId, body: $body) { id } }',
            [
                'itemId' => $itemId,
                'body' => $updateBody,
            ],
            $token
        );
    } catch (Throwable $updateError) {
        // A confirmed create_item is a delivered lead even if its annotation
        // fails. Keep conversion eligibility and notify through the existing
        // fallback channel, without attempting a second item creation.
        error_log('[i-feel lead form] item created; annotation failed');
        try {
            $notificationLead = $lead;
            $notificationLead['delivered_monday_item_id'] = (string) $itemId;
            fallback_mail($notificationLead, 'Monday item ' . (string) $itemId . ' was created, but its annotation failed.', $marketing);
        } catch (Throwable $notificationError) {
            error_log('[i-feel lead form] annotation fallback notification failed');
        }
    }

    $conversionProof = bin2hex(random_bytes(32));
    $_SESSION['ads_conversion_proof'] = [
        'hash' => hash('sha256', $conversionProof),
        'expires_at' => time() + 300,
        'monday_item_id' => (string) $itemId,
        'event_id' => $conversionEventId,
        'user_data' => enhanced_conversion_data($_POST),
    ];

    redirect_back('sent', $conversionProof);
} catch (Throwable $error) {
    error_log('[i-feel lead form] ' . $error->getMessage());

    if (fallback_mail($lead, $error->getMessage(), $marketing)) {
        redirect_back('sent-mail');
    }

    redirect_back('error');
}
