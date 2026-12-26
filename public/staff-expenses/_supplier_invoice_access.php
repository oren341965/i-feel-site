<?php
declare(strict_types=1);

function portal_supplier_invoice_url(?array $user): ?string
{
    if (($user['auth_method'] ?? null) !== 'company_email_code'
        || strtolower(trim((string) ($user['email'] ?? ''))) !== 'account@i-feel.co.il') {
        return null;
    }
    // This is a portal shortcut, not a replacement for the destination's sign-in.
    return 'https://ifeel-vat-ledger.oren341965.chatgpt.site/';
}
