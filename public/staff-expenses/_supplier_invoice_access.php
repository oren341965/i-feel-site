<?php
declare(strict_types=1);

function portal_supplier_invoice_url(?array $user): ?string
{
    if (($user['auth_method'] ?? null) !== 'company_email_code'
        || !in_array(strtolower(trim((string) ($user['email'] ?? ''))), [
            'account@i-feel.co.il',
            'oren@i-feel.co.il',
        ], true)) {
        return null;
    }
    // This is a portal shortcut, not a replacement for the destination's sign-in.
    return 'https://ifeel-vat-ledger.oren341965.chatgpt.site/';
}

function portal_render_active_loan_sources(): void
{
    ?>
    <section class="card form-card" aria-labelledby="active-loans-title">
        <h1 id="active-loans-title">הלוואות פעילות</h1>
        <p>מסמכי מקור ב־Dropbox. תאריך הדוח אינו אישור ליתרה הנוכחית או לשלמות הרשימה.</p>
        <ul>
            <li><a href="https://www.dropbox.com/home/Managment/%D7%9E%D7%90%D7%96%D7%A0%D7%99%D7%9D%20%D7%9E%D7%91%D7%95%D7%A7%D7%A8%20%D7%95%D7%91%D7%95%D7%97%D7%9F%20%D7%95%D7%99%D7%AA%D7%A8%D7%95%D7%AA%20%D7%91%D7%A0%D7%A7%D7%99%D7%9D%20%D7%95%D7%99%D7%AA%D7%A8%D7%95%D7%AA%20%D7%A1%D7%95%D7%A3%20%D7%A9%D7%A0%D7%94/%D7%9E%D7%A8%D7%9B%D7%A0%D7%AA%D7%99%D7%9C-%D7%94%D7%9C%D7%95%D7%95%D7%90%D7%95%D7%AA-2026-26-12" target="_blank" rel="noopener noreferrer">בנק מרכנתיל — תיקיית פירוט הלוואות, 26.12.2026</a></li>
            <li><a href="https://www.dropbox.com/preview/Managment/%D7%91%D7%A7%D7%A9%D7%AA%20%D7%94%D7%9C%D7%95%D7%95%D7%90%D7%94%20%D7%91%D7%A2%D7%A8%D7%91%D7%95%D7%AA%20%D7%9E%D7%93%D7%99%D7%A0%D7%94%20R-00317671%20-%20%D7%90%D7%99%D7%99%20%D7%A4%D7%99%D7%9C%20-%202026/Hapoalim-open-loans-2026-12-08-transcribed.csv" target="_blank" rel="noopener noreferrer">בנק הפועלים — תמלול דוח הלוואות פתוחות, 08.12.2026</a></li>
        </ul>
        <p>פתיחת המסמכים כפופה להרשאות Dropbox הקיימות.</p>
    </section>
    <?php
}
