<?php
declare(strict_types=1);

function portal_test_expect(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

$repositoryRoot = dirname(__DIR__, 2);
$storagePath = trim((string) getenv('PORTAL_TEST_STORAGE'));
if ($storagePath === '') {
    $storagePath = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'ifeel-portal-unit-' . bin2hex(random_bytes(6));
}

define('EXPENSE_PORTAL_STORAGE_PATH', $storagePath);
define('EXPENSE_PORTAL_MAIL_TRANSPORT', 'mail');

$_SERVER['HTTP_HOST'] = 'localhost:8080';
$_SERVER['DOCUMENT_ROOT'] = $repositoryRoot . DIRECTORY_SEPARATOR . 'public';
$_SERVER['REQUEST_URI'] = '/staff-expenses/';
$_SERVER['SCRIPT_NAME'] = '/staff-expenses/index.php';
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';

require_once $repositoryRoot . '/public/staff-expenses/_bootstrap.php';
require_once $repositoryRoot . '/public/staff-expenses/_ui.php';
require_once $repositoryRoot . '/public/staff-expenses/_email_auth.php';
require_once $repositoryRoot . '/public/staff-expenses/_employees.php';
require_once $repositoryRoot . '/public/staff-expenses/_vehicles.php';
require_once $repositoryRoot . '/public/staff-expenses/_vehicle_portal.php';
require_once $repositoryRoot . '/public/staff-expenses/_labels.php';
require_once $repositoryRoot . '/public/staff-expenses/_records.php';
require_once $repositoryRoot . '/public/staff-expenses/_notifications.php';
require_once $repositoryRoot . '/public/staff-expenses/_work_reports.php';
require_once $repositoryRoot . '/public/staff-expenses/_tenant_handovers.php';
require_once $repositoryRoot . '/public/staff-expenses/_history.php';
require_once $repositoryRoot . '/public/staff-expenses/_readiness.php';
require_once $repositoryRoot . '/public/staff-expenses/_mcohome_faults.php';
require_once $repositoryRoot . '/public/staff-expenses/_supervision.php';
require_once $repositoryRoot . '/public/staff-expenses/_installation_closeout.php';

try {
    $closeoutUrl = 'https://i-feel.monday.com/boards/123/pulses/456';
    $closeoutProject = [
        'name' => 'Example project', 'date' => 'Site visit', 'schedule' => 'Not booked',
        'evidence' => 'No verified receipt', 'monday' => $closeoutUrl,
        'tasks' => [['Installer', 'Confirm installation', 'Open']],
        'equipment' => [['Switch', '1', 'Unverified']], 'checks' => [['Delivery', 'Open']],
        'docs' => [['Source', $closeoutUrl]], 'viewers' => ['outside@example.com'],
    ];
    $closeoutSnapshot = ['snapshot_date' => '2026-11-09', 'projects' => [$closeoutProject]];
    $closeoutCurrent = ['projects' => [
        ['monday' => $closeoutUrl, 'viewers' => ['authorized@example.com'], 'approved_cost_budget' => 100],
        ['monday' => 'https://i-feel.monday.com/boards/123/pulses/789', 'name' => 'Other project'],
    ]];
    $closeoutMerged = portal_closeout_merge_snapshot($closeoutCurrent, $closeoutSnapshot);
    portal_test_expect(count($closeoutMerged['projects']) === 2, 'Import should retain unrelated projects.');
    portal_test_expect($closeoutMerged['projects'][0]['viewers'] === ['authorized@example.com'], 'Import should preserve permissions.');
    portal_test_expect($closeoutMerged['projects'][0]['approved_cost_budget'] === 100, 'Import should preserve verified economics.');
    portal_test_expect(portal_closeout_merge_snapshot($closeoutMerged, $closeoutSnapshot) === $closeoutMerged, 'Import should be idempotent.');
    portal_test_expect(portal_closeout_merge_snapshot([], $closeoutSnapshot)['projects'][0]['viewers'] === [], 'New records must default to managers only.');
    $economics = [
        'contract_net' => 10000, 'payment_url' => $closeoutUrl,
        'delivered_equipment_cost' => 3500, 'equipment_cost_url' => $closeoutUrl,
        'actual_worker_days' => 2, 'actual_work_url' => $closeoutUrl,
        'other_cost' => 0, 'other_cost_url' => $closeoutUrl,
        'planned_worker_days' => 1, 'schedule_url' => $closeoutUrl,
        'remaining_equipment_cost' => 200, 'remaining_other_cost' => 0, 'remaining_cost_url' => $closeoutUrl,
    ];
    $projection = portal_closeout_economics(portal_closeout_validate_economics($economics));
    portal_test_expect($projection['labor'] === 4800.0 && $projection['margin'] === 1700.0, 'Fully loaded actual labor is incorrect.');
    portal_test_expect($projection['forecast_margin'] === -900.0, 'Forecast must include remaining labor and equipment.');
    unset($economics['equipment_cost_url']);
    portal_test_expect(portal_closeout_economics($economics)['forecast_margin'] === null, 'Costs without evidence must not produce a loss.');
    $closeoutSnapshot['projects'][] = $closeoutProject;
    try {
        portal_closeout_merge_snapshot($closeoutCurrent, $closeoutSnapshot);
        throw new RuntimeException('Duplicate Monday cards must be rejected.');
    } catch (InvalidArgumentException $expected) {
    }

    portal_test_expect(
        defined('IFEEL_PORTAL_SESSION_COOKIE_PATH')
        && constant('IFEEL_PORTAL_SESSION_COOKIE_PATH') === '/staff-expenses/',
        'The employee portal must define its own default session cookie path.'
    );
    $portalCss = (string) file_get_contents($repositoryRoot . '/public/staff-expenses/portal.css');
    portal_test_expect(
        str_contains($portalCss, '--bg: #000000;')
        && str_contains($portalCss, '--page-text: #ffffff;')
        && str_contains($portalCss, '--page-muted: #f1f5f9;')
        && str_contains($portalCss, 'background: var(--bg);')
        && str_contains($portalCss, 'color: var(--page-text);')
        && str_contains($portalCss, 'font-weight: 900;')
        && str_contains($portalCss, 'text-shadow:'),
        'The employee portal must use a black page background with strong high-contrast page text.'
    );
    $portalAppSource = (string) file_get_contents($repositoryRoot . '/public/staff-expenses/_app.php');
    portal_test_expect(
        str_contains($portalAppSource, 'background:#000;color:#10233f'),
        'The standalone maintenance page must use the employee portal black background.'
    );

    $_POST['mcohome_test_value'] = '  abcdef  ';
    portal_test_expect(
        mcohome_post_value('mcohome_test_value', 3) === 'abc',
        'MCOHome form values must use the portal substring compatibility helper.'
    );
    unset($_POST['mcohome_test_value']);
    $mcohomeHelperSource = (string) file_get_contents($repositoryRoot . '/public/staff-expenses/_mcohome_faults.php');
    portal_test_expect(
        strpos($mcohomeHelperSource, 'mb_substr(') === false,
        'MCOHome must not require the optional mbstring extension at runtime.'
    );
    $mcohomePageSource = (string) file_get_contents($repositoryRoot . '/public/staff-expenses/mcohome.php');
    $mcohomeWorkReportsInclude = strpos($mcohomePageSource, "require_once __DIR__ . '/_work_reports.php';");
    $mcohomeLabelsInclude = strpos($mcohomePageSource, "require_once __DIR__ . '/_labels.php';");
    portal_test_expect(
        $mcohomeWorkReportsInclude !== false
        && $mcohomeLabelsInclude !== false
        && $mcohomeWorkReportsInclude < $mcohomeLabelsInclude,
        'MCOHome must load navigation dependencies before _labels.php.'
    );

    portal_test_expect(
        portal_normalize_company_email('Worker@I-FEEL.CO.IL') === 'worker@i-feel.co.il',
        'Company email normalization failed.'
    );
    portal_test_expect(
        portal_normalize_company_email('worker@gmail.com') === null,
        'External email was accepted.'
    );
    portal_test_expect(
        portal_normalize_company_email('worker@sub.i-feel.co.il') === null,
        'Subdomain email was accepted.'
    );
    portal_test_expect(
        in_array('oren@i-feel.co.il', portal_email_admins(), true),
        'Default admin email is missing.'
    );
    portal_test_expect(
        portal_normalize_israeli_mobile('+972 54-565-1060') === '054-565-1060',
        'International Israeli mobile normalization failed.'
    );
    portal_test_expect(
        portal_normalize_israeli_mobile('542292103') === '054-229-2103',
        'Nine digit Israeli mobile normalization failed.'
    );
    portal_test_expect(
        portal_normalize_israeli_mobile('03-508-9553') === null,
        'A landline was accepted as an employee mobile.'
    );

    $directoryRows = implode("\n", [
        "שם מלא\tדואר אלקטרוני\tטלפון\tיום לידה\tחודש לידה",
        "Test Worker\tworker@i-feel.co.il\t+972 54-111-2233\t15\t7",
        "No Birthday\tother@i-feel.co.il\t0523334455\t\t",
    ]);
    portal_test_expect(portal_import_employee_directory($directoryRows) === 2, 'Employee directory import count is wrong.');
    $directoryEmployee = ['email' => 'worker@i-feel.co.il', 'display_name' => 'worker@i-feel.co.il'];
    portal_test_expect(
        portal_employee_directory_entry($directoryEmployee)['phone'] === '054-111-2233',
        'Employee phone was not loaded from private directory.'
    );
    portal_test_expect(
        portal_employee_has_birthday_this_month($directoryEmployee, 7),
        'Birthday month was not detected.'
    );
    portal_test_expect(
        !portal_employee_has_birthday_this_month($directoryEmployee, 8),
        'Birthday banner would display in the wrong month.'
    );
    $savedEmployeeProfile = portal_save_employee_profile(
        ['email' => 'worker@i-feel.co.il'],
        'Updated Worker',
        '+972 54-777-8899'
    );
    portal_test_expect(
        ($savedEmployeeProfile['phone'] ?? '') === '054-777-8899'
        && ($savedEmployeeProfile['birth_day'] ?? 0) === 15
        && ($savedEmployeeProfile['birth_month'] ?? 0) === 7,
        'Permanent employee profile did not normalize the phone or preserve the birthday.'
    );
    $giftYear = (int) date('Y');
    portal_test_expect(
        portal_normalize_vehicle_plate('123-45-678') === '12345678'
        && portal_format_vehicle_plate('12345678') === '123-45-678',
        'Vehicle plate normalization failed.'
    );
    $vehicleRows = implode("\n", [
        "דוא״ל עובד\tמספר רכב\tיצרן ודגם\tשנתון\tתוקף טסט\tתוקף ביטוח\tחברת ביטוח\tמספר פוליסה\tהערות",
        "worker@i-feel.co.il\t123-45-678\tTest Car\t2024\t13/08/{$giftYear}\t{$giftYear}-08-13\tTest Insurance\tPOLICY-1\tTest only",
    ]);
    portal_test_expect(portal_import_vehicle_directory($vehicleRows) === 1, 'Vehicle directory import count is wrong.');
    $employeeVehicles = portal_vehicles_for_employee($directoryEmployee);
    portal_test_expect(
        count($employeeVehicles) === 1
        && ($employeeVehicles[0]['plate'] ?? '') === '12345678',
        'Employee vehicle assignment failed.'
    );
    portal_test_expect(
        portal_vehicles_for_employee(['email' => 'other@i-feel.co.il']) === [],
        'Employee vehicle lookup exposed another employee vehicle.'
    );
    $vehicleDocument = portal_register_vehicle_document(
        '123-45-678',
        'third_party',
        '2027-05-31',
        'TEST-THIRD-PARTY',
        [
            'original_name' => 'third-party.pdf',
            'storage_name' => 'test-document.pdf',
            'mime' => 'application/pdf',
            'size' => 128,
            'sha256' => str_repeat('a', 64),
        ],
        'abcdefabcdefabcdefabcdef'
    );
    $vehicleAfterDocument = portal_vehicle_directory()['12345678'] ?? [];
    portal_test_expect(
        ($vehicleDocument['type_label'] ?? '') === 'ביטוח צד ג׳'
        && ($vehicleAfterDocument['third_party_insurance_due_date'] ?? '') === '2027-05-31'
        && ($vehicleAfterDocument['comprehensive_insurance_due_date'] ?? '') === '',
        'Third-party policy was not stored separately from comprehensive insurance.'
    );
    portal_test_expect(
        count(portal_vehicle_documents_for_user(['email' => 'worker@i-feel.co.il', 'role' => 'employee'], '12345678')) === 1
        && count(portal_vehicle_documents_for_user(['email' => 'oren@i-feel.co.il', 'role' => 'admin'], '12345678')) === 1
        && portal_vehicle_documents_for_user(['email' => 'other@i-feel.co.il', 'role' => 'employee'], '12345678') === [],
        'Vehicle document access control is incorrect.'
    );
    $repairRecord = [
        'id' => portal_new_record_id(),
        'type' => 'vehicle',
        'created_at' => gmdate('c'),
        'details' => ['vehicle_category' => 'repair', 'vehicle_plate' => '123-45-678', 'invoice_number' => 'TEST-INVOICE'],
        'attachments' => [['original_name' => 'repair.pdf', 'storage_name' => 'repair.pdf', 'mime' => 'application/pdf']],
    ];
    $worker = ['email' => 'worker@i-feel.co.il', 'role' => 'employee'];
    $linkedRepair = portal_link_vehicle_expense($repairRecord, $worker);
    portal_save_record($linkedRepair);
    $repairFiles = portal_record_dir($linkedRepair['id']) . '/files';
    portal_ensure_directory($repairFiles);
    file_put_contents($repairFiles . '/repair.pdf', 'test invoice');
    $archivedInvoices = array_values(array_filter(portal_vehicle_documents_for_user($worker, '12345678'), static fn(array $doc): bool => isset($doc['source_record_id'])));
    portal_test_expect(
        count($archivedInvoices) === 1
        && $archivedInvoices[0]['source_record_id'] === $linkedRepair['id']
        && $archivedInvoices[0]['policy_number'] === 'TEST-INVOICE'
        && file_get_contents(portal_record_dir($archivedInvoices[0]['source_record_id']) . '/files/' . $archivedInvoices[0]['attachment']['storage_name']) === 'test invoice',
        'Repair invoice is not available from the correct vehicle file.'
    );
    portal_test_expect(
        count(portal_vehicle_documents_for_user($worker, '12345678')) === 2
        && portal_vehicle_expense_documents('87654321') === []
        && portal_vehicle_documents_for_user(['email' => 'other@i-feel.co.il', 'role' => 'employee'], '12345678') === [],
        'Vehicle invoices were duplicated or exposed outside the matching vehicle.'
    );
    $wrongVehicleRejected = false;
    try {
        portal_link_vehicle_expense($repairRecord, ['email' => 'other@i-feel.co.il', 'role' => 'employee']);
    } catch (RuntimeException $expected) {
        $wrongVehicleRejected = true;
    }
    portal_test_expect($wrongVehicleRejected, 'An employee can archive an invoice under another employee vehicle.');
    portal_remove_tree(portal_record_dir($linkedRepair['id']));
    $minimalVehicleRows = implode("\n", [
        "דוא״ל עובד\tמספר רכב",
        "worker@i-feel.co.il\t876-54-321",
    ]);
    $minimalVehicleAssignment = portal_parse_vehicle_directory_text($minimalVehicleRows);
    portal_test_expect(
        count($minimalVehicleAssignment) === 1
        && ($minimalVehicleAssignment['87654321']['employee_email'] ?? '') === 'worker@i-feel.co.il',
        'Email and plate should be sufficient for an initial vehicle assignment.'
    );
    portal_test_expect(
        portal_installation_form_url() === 'https://www.superform.spot-nik.com/form/63cd90e88ff7b62b2d669d62',
        'Monday installation form URL is incorrect.'
    );
    $sentVehicleEmails = [];
    $vehicleMailer = static function (
        string $recipient,
        string $subject,
        string $body,
        array $attachments
    ) use (&$sentVehicleEmails): bool {
        $sentVehicleEmails[] = compact('recipient', 'subject', 'body', 'attachments');
        return true;
    };
    $vehicleReminder = portal_process_vehicle_notifications(
        new DateTimeImmutable($giftYear . '-07-14 08:00:00', new DateTimeZone('Asia/Jerusalem')),
        $vehicleMailer
    );
    portal_test_expect(
        ($vehicleReminder['reminders_sent'] ?? 0) === 2
        && ($vehicleReminder['emails_sent'] ?? 0) === 4
        && ($sentVehicleEmails[0]['recipient'] ?? '') === 'worker@i-feel.co.il'
        && ($sentVehicleEmails[1]['recipient'] ?? '') === 'oren@i-feel.co.il',
        'Vehicle reminders were not sent to the employee and Oren.'
    );
    portal_process_vehicle_notifications(
        new DateTimeImmutable($giftYear . '-07-14 10:00:00', new DateTimeZone('Asia/Jerusalem')),
        $vehicleMailer
    );
    portal_test_expect(count($sentVehicleEmails) === 4, 'Vehicle reminders were sent more than once.');
    $sourceVehicleRows = implode("\n", [
        "שם\tאימייל\tרכב\tמספר רכב\tרישיון תקף\tתוקף רישיון\tמספר רישיון\tטסט תקף\tתוקף טסט\tביטוח חובה תקף\tתוקף ביטוח חובה\tביטוח מקיף תקף\tתוקף ביטוח מקיף\tחשבוניות הוגשו\tחודש חשבוניות\tסכום חשבוניות\tפירוט חשבוניות\tק\"מ נוכחי\tהערות\tעדכון אחרון\tחודש מילוי\tתזכורת נשלחה",
        "Test Worker\tworker@i-feel.co.il\tTest Car 2024\t123-45-678\tתקף\t15.08.2031\t1234567\tתקף\t26/05/27\tלא תקף\t30.06.26\tתקף\t20.6.27\tכן\t\t\t\t141174\tTest note\t13/07/2026\t7/2026\t",
    ]);
    portal_test_expect(portal_import_vehicle_directory($sourceVehicleRows) === 1, 'Google Sheet vehicle format was not imported.');
    $sourceVehicle = portal_vehicles_for_employee($directoryEmployee)[0] ?? [];
    portal_test_expect(
        ($sourceVehicle['license_due_date'] ?? '') === '2031-08-15'
        && ($sourceVehicle['test_due_date'] ?? '') === '2027-05-26'
        && ($sourceVehicle['compulsory_insurance_due_date'] ?? '') === '2026-06-30'
        && ($sourceVehicle['comprehensive_insurance_due_date'] ?? '') === '2027-06-20'
        && ($sourceVehicle['current_km'] ?? '') === '141174',
        'Google Sheet vehicle fields were not mapped correctly: ' . json_encode($sourceVehicle, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
    );
    $selfUpdatedVehicle = portal_save_employee_vehicle(
        ['email' => 'worker@i-feel.co.il'],
        [
            'existing_plate' => '12345678',
            'plate' => '123-45-678',
            'make_model' => 'Test Car Updated',
            'year' => '2025',
            'test_due_date' => '2028-05-26',
            'insurance_due_date' => '2028-06-30',
            'insurance_company' => 'Updated Insurance',
            'policy_number' => 'UPDATED-1',
            'notes' => 'Annual self-service update',
        ]
    );
    portal_test_expect(
        ($selfUpdatedVehicle['test_due_date'] ?? '') === '2028-05-26'
        && ($selfUpdatedVehicle['compulsory_insurance_due_date'] ?? '') === '2028-06-30'
        && ($selfUpdatedVehicle['employee_email'] ?? '') === 'worker@i-feel.co.il',
        'Employee annual vehicle update was not saved.'
    );
    $monthlyReminderEmails = [];
    $monthlyMailer = static function (string $recipient, string $subject, string $body, array $attachments) use (&$monthlyReminderEmails): bool {
        $monthlyReminderEmails[] = compact('recipient', 'subject', 'body', 'attachments');
        return true;
    };
    $monthlyReminder = portal_process_vehicle_monthly_reminders(
        new DateTimeImmutable('2026-07-01 08:00:00', new DateTimeZone('Asia/Jerusalem')),
        $monthlyMailer
    );
    portal_test_expect(
        ($monthlyReminder['sent'] ?? 0) === 1
        && ($monthlyReminderEmails[0]['recipient'] ?? '') === 'worker@i-feel.co.il',
        'Monthly vehicle reminder was not sent to the assigned employee.'
    );
    portal_process_vehicle_monthly_reminders(
        new DateTimeImmutable('2026-07-01 10:00:00', new DateTimeZone('Asia/Jerusalem')),
        $monthlyMailer
    );
    portal_test_expect(count($monthlyReminderEmails) === 1, 'Monthly vehicle reminder was sent more than once on the same day.');
    $nextDailyReminder = portal_process_vehicle_monthly_reminders(
        new DateTimeImmutable('2026-07-03 08:00:00', new DateTimeZone('Asia/Jerusalem')),
        $monthlyMailer
    );
    portal_test_expect(
        ($nextDailyReminder['sent'] ?? 0) === 1
        && count($monthlyReminderEmails) === 2,
        'Monthly vehicle reminder was not repeated on the next outstanding day.'
    );
    $escalatedReminder = portal_process_vehicle_monthly_reminders(
        new DateTimeImmutable('2026-07-08 08:00:00', new DateTimeZone('Asia/Jerusalem')),
        $monthlyMailer
    );
    portal_test_expect(
        ($escalatedReminder['sent'] ?? 0) === 1
        && ($escalatedReminder['missing_flagged'] ?? 0) === 1
        && ($monthlyReminderEmails[2]['recipient'] ?? '') === 'worker@i-feel.co.il'
        && ($monthlyReminderEmails[3]['recipient'] ?? '') === 'oren@i-feel.co.il',
        'Day-eight reminder was not sent to both the driver and Oren.'
    );
    portal_save_birthday_gift(
        'worker@i-feel.co.il',
        $giftYear,
        'Test Gift',
        'A personal birthday message',
        'TEST-COUPON',
        'https://example.com/redeem',
        []
    );
    $savedGift = portal_birthday_gift('worker@i-feel.co.il', $giftYear);
    portal_test_expect(
        ($savedGift['coupon_code'] ?? '') === 'TEST-COUPON',
        'Birthday gift coupon was not stored.'
    );
    $sentBirthdayEmails = [];
    $testBirthdayMailer = static function (
        string $recipient,
        string $subject,
        string $body,
        array $attachments
    ) use (&$sentBirthdayEmails): bool {
        $sentBirthdayEmails[] = compact('recipient', 'subject', 'body', 'attachments');
        return true;
    };
    $reminderResult = portal_process_birthday_notifications(
        new DateTimeImmutable($giftYear . '-07-14 08:00:00', new DateTimeZone('Asia/Jerusalem')),
        $testBirthdayMailer
    );
    portal_test_expect(
        ($reminderResult['reminders_sent'] ?? 0) === 1
        && ($sentBirthdayEmails[0]['recipient'] ?? '') === 'oren@i-feel.co.il'
        && str_contains((string) ($sentBirthdayEmails[0]['body'] ?? ''), 'TEST-COUPON'),
        'The day-before birthday reminder was not sent to Oren.'
    );
    portal_process_birthday_notifications(
        new DateTimeImmutable($giftYear . '-07-14 10:00:00', new DateTimeZone('Asia/Jerusalem')),
        $testBirthdayMailer
    );
    portal_test_expect(count($sentBirthdayEmails) === 1, 'Birthday reminder was sent more than once.');
    $greetingResult = portal_process_birthday_notifications(
        new DateTimeImmutable($giftYear . '-07-15 08:00:00', new DateTimeZone('Asia/Jerusalem')),
        $testBirthdayMailer
    );
    portal_test_expect(
        ($greetingResult['greetings_sent'] ?? 0) === 1
        && ($sentBirthdayEmails[1]['recipient'] ?? '') === 'worker@i-feel.co.il'
        && str_contains((string) ($sentBirthdayEmails[1]['body'] ?? ''), 'TEST-COUPON'),
        'Birthday greeting and gift were not sent to the employee.'
    );

    portal_test_expect(portal_ini_bytes('12M') === 12 * 1024 * 1024, '12M parsing failed.');
    portal_test_expect(portal_ini_bytes('1G') === 1024 * 1024 * 1024, '1G parsing failed.');
    portal_test_expect(
        !portal_path_is_within($storagePath, $_SERVER['DOCUMENT_ROOT']),
        'Test storage unexpectedly resolves inside the public document root.'
    );

    $magicLink = portal_create_magic_link('worker@i-feel.co.il');
    parse_str((string) parse_url((string) $magicLink['url'], PHP_URL_QUERY), $magicQuery);
    $magicToken = (string) ($magicQuery['login_token'] ?? '');
    portal_test_expect(
        strlen($magicToken) === 64 && str_starts_with((string) $magicLink['url'], 'http://localhost:8080/staff-expenses/'),
        'Magic-link URL was not generated safely.'
    );
    portal_test_expect(
        portal_consume_magic_link($magicToken) === 'worker@i-feel.co.il',
        'Valid magic link was not accepted.'
    );
    try {
        portal_consume_magic_link($magicToken);
        throw new RuntimeException('A magic link was accepted twice.');
    } catch (RuntimeException $error) {
        portal_test_expect($error->getMessage() !== 'A magic link was accepted twice.', $error->getMessage());
    }

    $expiredMagicLink = portal_create_magic_link('worker@i-feel.co.il');
    parse_str((string) parse_url((string) $expiredMagicLink['url'], PHP_URL_QUERY), $expiredMagicQuery);
    $expiredMagicToken = (string) ($expiredMagicQuery['login_token'] ?? '');
    portal_json_write((string) $expiredMagicLink['path'], [
        'email' => 'worker@i-feel.co.il',
        'created_at' => time() - 700,
        'expires_at' => time() - 1,
    ]);
    try {
        portal_consume_magic_link($expiredMagicToken);
        throw new RuntimeException('An expired magic link was accepted.');
    } catch (RuntimeException $error) {
        portal_test_expect($error->getMessage() !== 'An expired magic link was accepted.', $error->getMessage());
    }

    portal_create_remembered_login('worker@i-feel.co.il');
    $firstRememberToken = (string) ($_COOKIE[IFEEL_PORTAL_REMEMBER_COOKIE] ?? '');
    portal_test_expect(
        strlen($firstRememberToken) === 64 && is_file(portal_remember_file($firstRememberToken)),
        'Remembered-device credential was not stored.'
    );
    unset($_SESSION['portal_user']);
    $rememberedUser = portal_restore_remembered_login();
    $rotatedRememberToken = (string) ($_COOKIE[IFEEL_PORTAL_REMEMBER_COOKIE] ?? '');
    portal_test_expect(
        ($rememberedUser['email'] ?? '') === 'worker@i-feel.co.il'
        && $rotatedRememberToken !== $firstRememberToken
        && !is_file(portal_remember_file($firstRememberToken))
        && is_file(portal_remember_file($rotatedRememberToken)),
        'Remembered-device session was not restored and rotated.'
    );
    portal_logout();
    portal_test_expect(
        !isset($_COOKIE[IFEEL_PORTAL_REMEMBER_COOKIE])
        && !is_file(portal_remember_file($rotatedRememberToken)),
        'Logout did not revoke the remembered-device credential.'
    );
    if (session_status() !== PHP_SESSION_ACTIVE) {
        session_start();
    }

    $knownCode = '123456';
    $_SESSION['portal_email_challenge'] = [
        'email' => 'worker@i-feel.co.il',
        'code_hash' => password_hash($knownCode, PASSWORD_DEFAULT),
        'created_at' => time(),
        'sent_at' => time(),
        'expires_at' => time() + 600,
        'attempts' => 0,
    ];
    for ($attempt = 1; $attempt <= IFEEL_PORTAL_EMAIL_CODE_MAX_ATTEMPTS; $attempt++) {
        try {
            portal_verify_email_code('000000');
            throw new RuntimeException('Wrong email code was accepted.');
        } catch (RuntimeException $error) {
            portal_test_expect($error->getMessage() !== 'Wrong email code was accepted.', $error->getMessage());
        }
    }
    portal_test_expect(portal_email_challenge() === null, 'Challenge survived five wrong attempts.');
    portal_clear_login_failures();

    $_SESSION['portal_email_challenge'] = [
        'email' => 'worker@i-feel.co.il',
        'code_hash' => password_hash($knownCode, PASSWORD_DEFAULT),
        'created_at' => time(),
        'sent_at' => time(),
        'expires_at' => time() + 600,
        'attempts' => 0,
    ];
    $employee = portal_verify_email_code($knownCode);
    portal_test_expect(($employee['role'] ?? '') === 'employee', 'Employee role was not assigned.');
    portal_test_expect(($employee['email'] ?? '') === 'worker@i-feel.co.il', 'Verified email was not bound.');

    $ownRecordId = portal_new_record_id();
    portal_ensure_directory(portal_record_dir($ownRecordId));
    portal_save_record([
        'id' => $ownRecordId,
        'employee' => ['name' => 'Worker Name', 'email' => 'worker@i-feel.co.il', 'phone' => '050-0000000'],
        'created_at' => '2026-07-24T10:00:00Z',
    ]);
    $otherRecordId = portal_new_record_id();
    portal_ensure_directory(portal_record_dir($otherRecordId));
    portal_save_record([
        'id' => $otherRecordId,
        'employee' => ['name' => 'Other Worker', 'email' => 'other@i-feel.co.il', 'phone' => '050-1111111'],
        'created_at' => '2026-07-24T09:00:00Z',
    ]);
    $employeeRecords = portal_records_for_employee($employee);
    portal_test_expect(count($employeeRecords) === 1, 'Employee history exposed another employee record.');
    portal_test_expect(($employeeRecords[0]['id'] ?? '') === $ownRecordId, 'Employee history omitted the employee record.');
    portal_test_expect(
        portal_user_can_download_record($employee, $employeeRecords[0]),
        'Employee could not access an attachment from their own record.'
    );
    portal_test_expect(
        !portal_user_can_download_record($employee, portal_load_record($otherRecordId)),
        'Employee could access another employee record.'
    );
    portal_test_expect(
        portal_user_can_download_record(
            ['role' => 'admin', 'email' => 'oren@i-feel.co.il'],
            portal_load_record($otherRecordId)
        ),
        'Admin could not access an employee record.'
    );
    $employeeProfile = portal_employee_profile($employee);
    portal_test_expect(($employeeProfile['name'] ?? '') === 'Updated Worker', 'Permanent employee profile name did not take precedence.');
    portal_test_expect(($employeeProfile['phone'] ?? '') === '054-777-8899', 'Permanent employee profile phone did not take precedence.');

    unset($_SESSION['portal_user']);
    $_SESSION['portal_email_challenge'] = [
        'email' => 'oren@i-feel.co.il',
        'code_hash' => password_hash($knownCode, PASSWORD_DEFAULT),
        'created_at' => time(),
        'sent_at' => time(),
        'expires_at' => time() + 600,
        'attempts' => 0,
    ];
    $admin = portal_verify_email_code($knownCode);
    portal_test_expect(($admin['role'] ?? '') === 'admin', 'Admin role was not assigned.');

    portal_record_email_send_attempt('worker@i-feel.co.il');
    portal_test_expect(
        portal_email_send_retry_after('worker@i-feel.co.il') > 0,
        'Cross-session email resend throttling failed.'
    );

    portal_test_expect(portal_csv_value('=2+2') === "'=2+2", 'CSV formula was not neutralized.');
    portal_test_expect(portal_csv_value('  @SUM(A1)') === "'  @SUM(A1)", 'CSV formula with whitespace was not neutralized.');
    portal_test_expect(portal_csv_value('ordinary text') === 'ordinary text', 'Safe CSV text was modified.');
    $notificationRecipients = portal_expense_notification_recipients(['employee' => ['email' => 'Worker@I-FEEL.CO.IL']]);
    portal_test_expect(
        in_array('account@i-feel.co.il', $notificationRecipients, true)
        && in_array('oren@i-feel.co.il', $notificationRecipients, true)
        && in_array('worker@i-feel.co.il', $notificationRecipients, true)
        && count($notificationRecipients) === 3,
        'Expense notification recipients are incomplete.'
    );
    $oldExpenseRecipients = getenv('EXPENSE_PORTAL_REPORT_RECIPIENTS');
    putenv('EXPENSE_PORTAL_REPORT_RECIPIENTS=oren@i-feel.co.il,other@i-feel.co.il');
    portal_test_expect(
        portal_expense_notification_recipients(['employee' => ['email' => 'worker@i-feel.co.il']])
            === ['oren@i-feel.co.il', 'account@i-feel.co.il', 'worker@i-feel.co.il'],
        'Legacy configuration must not omit required recipients or add unrelated employees.'
    );
    portal_test_expect(
        portal_expense_notification_recipients(['employee' => ['email' => 'ACCOUNT@I-FEEL.CO.IL']])
            === ['oren@i-feel.co.il', 'account@i-feel.co.il'],
        'An expense submitted by accounting must not be sent twice to accounting.'
    );
    portal_test_expect(
        portal_expense_notification_recipients(['employee' => ['email' => 'worker@example.com']])
            === ['oren@i-feel.co.il', 'account@i-feel.co.il'],
        'Invalid employee addresses must not receive expense documents.'
    );
    putenv($oldExpenseRecipients === false ? 'EXPENSE_PORTAL_REPORT_RECIPIENTS' : 'EXPENSE_PORTAL_REPORT_RECIPIENTS=' . $oldExpenseRecipients);
    portal_test_expect(
        portal_work_report_recipient() === 'myhome@i-feel.co.il',
        'Work report recipient is not MyHome.'
    );
    portal_test_expect(
        IFEEL_HANDOVER_BOARD_ID === '18399467324'
        && IFEEL_HANDOVER_SALES_BOARD_ID === '2732725332',
        'Tenant handovers are not mapped to the dedicated residents board and its linked sales board.'
    );
    $handoverResident = portal_handover_normalize_resident([
        'id' => '12345',
        'name' => 'Test Resident',
        'column_values' => [
            ['id' => 'lookup_mm0m2n3j', 'text' => ''],
            ['id' => 'text_mm0w7c0j', 'text' => '2'],
            ['id' => 'phone2', 'text' => '050-123-4567'],
            ['id' => 'email', 'text' => 'Resident@Example.com'],
            ['id' => 'status', 'text' => 'נא לבחור'],
        ],
        'linked_items' => [[
            'id' => '54321',
            'column_values' => [
                ['id' => 'numbers21', 'text' => '7'],
                ['id' => 'text8', 'text' => ''],
                ['id' => 'phone', 'text' => ''],
                ['id' => '_____3', 'text' => ''],
                ['id' => 'location7', 'text' => 'Test address'],
            ],
        ]],
    ], 'test-project', 'Test Project');
    portal_test_expect(
        $handoverResident !== null
        && ($handoverResident['email'] ?? '') === 'resident@example.com'
        && ($handoverResident['phone_digits'] ?? '') === '0501234567',
        'Dedicated Monday resident normalization failed.'
    );
    portal_test_expect(
        portal_handover_credentials($handoverResident)['password'] === '0501234567',
        'Tenant handover credentials were not derived from the resident phone.'
    );
    $lifecycleStatusSource = [
        'id' => '54321',
        'name' => 'Lifecycle Resident',
        'column_values' => [
            ['id' => 'lookup_mm0m2n3j', 'text' => '9'],
            ['id' => 'status', 'text' => 'התקנה הסתיימה'],
        ],
    ];
    portal_test_expect(
        portal_handover_normalize_resident($lifecycleStatusSource, 'test-project', 'Test Project') !== null,
        'A resident on the dedicated board was incorrectly filtered by lifecycle status.'
    );
    $mergedHandoverProjects = portal_handover_merge_project_groups([
        ['id' => 'project-a', 'title' => 'אביטל 13 מאנדיי.xlsx', 'archived' => false, 'deleted' => false],
        ['id' => 'project-b', 'title' => '  אביטל   13 ', 'archived' => false, 'deleted' => false],
        ['id' => 'project-c', 'title' => 'אביטל 13', 'archived' => true, 'deleted' => false],
        ['id' => 'topics', 'title' => 'דיירים - בהתקנה', 'archived' => false, 'deleted' => false],
    ]);
    $mergedHandoverProject = $mergedHandoverProjects['project-b'] ?? [];
    portal_test_expect(
        count($mergedHandoverProjects) === 1
        && ($mergedHandoverProject['title'] ?? '') === 'אביטל 13'
        && ($mergedHandoverProject['group_ids'] ?? []) === ['project-b'],
        'Non-project and import groups were not excluded from the dedicated board.'
    );
    portal_test_expect(
        portal_handover_search_term('  Search   Resident ') === 'Search Resident'
        && portal_handover_text_contains('Search Resident', 'resident'),
        'Tenant handover search terms were not normalized or matched case-insensitively.'
    );
    $handoverSearchProjects = portal_handover_search_projects([
        'search-project' => ['id' => 'search-project', 'title' => 'Search Project'],
        'other-project' => ['id' => 'other-project', 'title' => 'Other Project'],
    ], 'search');
    $handoverSearchResidents = portal_handover_search_resident_matches([
        '1003' => ['item_id' => '1003', 'project_id' => 'search-project', 'name' => 'Search Resident'],
        '1004' => ['item_id' => '1004', 'project_id' => 'search-project', 'name' => 'Other Resident'],
    ], 'Search Resident');
    portal_test_expect(
        array_keys($handoverSearchProjects) === ['search-project']
        && array_keys($handoverSearchResidents) === [1003],
        'Tenant handover project and resident filters failed.'
    );
    $handoverRecipients = portal_handover_internal_recipients(['email' => 'worker@i-feel.co.il']);
    portal_test_expect(
        in_array('sagiv@i-feel.co.il', $handoverRecipients, true)
        && in_array('support@i-feel.co.il', $handoverRecipients, true)
        && in_array('worker@i-feel.co.il', $handoverRecipients, true),
        'Tenant handover recipients are incomplete.'
    );
    portal_test_expect(
        portal_handover_controller_location('other', 'חדר שירות') === 'אחר: חדר שירות',
        'Custom controller location was not normalized.'
    );
    portal_test_expect(
        portal_handover_ready_label('delivered_with_app_link') === 'נמסר עם קישור לאפליקציה'
        && portal_handover_ready_label('completed_without_app_link') === 'הסתיים ללא קישור לאפליקציה'
        && portal_handover_ready_label('ready_for_delivery') === 'מוכן למסירה'
        && portal_handover_ready_label('not_ready_return_required') === 'לא מוכן — יש לחזור',
        'Tenant handover delivery status labels are wrong.'
    );
    portal_test_expect(
        portal_handover_cloud_link('https://cloud.example.com/customer/1001') === 'https://cloud.example.com/customer/1001'
        && portal_handover_cloud_link('http://cloud.example.com/customer/1001') === ''
        && portal_handover_cloud_link('javascript:alert(1)') === ''
        && portal_handover_support_url() === 'https://i-feel.co.il/smart-home-support/',
        'Tenant handover cloud or support links were not validated correctly.'
    );
    $handoverCustomerEmail = [
        'resident' => ['name' => 'Test Resident', 'apartment' => '12', 'building' => '2', 'project_title' => 'Test Project'],
        'credentials' => ['username' => 'resident@example.com', 'password' => '0501234567'],
        'details' => ['cloud_link' => 'https://cloud.example.com/customer/1001'],
    ];
    portal_test_expect(
        str_contains(portal_handover_resident_email_body($handoverCustomerEmail), 'https://cloud.example.com/customer/1001')
        && str_contains(portal_handover_resident_email_body($handoverCustomerEmail), portal_handover_support_url())
        && str_contains(portal_handover_resident_email_html($handoverCustomerEmail), 'tenant-handover-support-qr.png')
        && str_contains(portal_handover_resident_email_html($handoverCustomerEmail), 'פתיחת מערכת הבית החכם בענן')
        && is_file($repositoryRoot . '/public/assets/tenant-handover-support-qr.png'),
        'Tenant handover customer email omitted the cloud link, connection instructions, or support QR code.'
    );
    portal_test_expect(
        portal_handover_switch_9_label('shutter_2_light_2') === '2 תריסים ו-2 תאורות'
        && portal_handover_captive_shutter_24v_label('installed_activated') === 'יש והופעל'
        && portal_handover_captive_shutter_24v_label('not_in_project') === 'אין בפרויקט'
        && portal_handover_hvac_connection_label('none') === 'אין חיבור למזגן'
        && portal_handover_hvac_connection_label('ir') === 'חיבור באמצעות IR'
        && portal_handover_hvac_connection_label('dry_contact_panel_9') === 'חיבור באמצעות מגע יבש מפאנל 9'
        && portal_handover_hvac_connection_label('micromodule') === 'חיבור באמצעות מיקרומודול'
        && portal_handover_boiler_label('avatto') === 'AVATTO'
        && portal_handover_boiler_label('domex') === 'DOMEX'
        && portal_handover_boiler_label('none') === 'אין'
        && portal_handover_boiler_label('switcher') === 'סוויטשר',
        'Structured handover switch, HVAC, or boiler labels are wrong.'
    );
    $switch9EmailLines = portal_handover_switch_9_email_lines([
        'switch_9_count' => 2,
        'switch_9_units' => [
            ['configuration' => 'shutter_2_light_2', 'location' => 'כניסה'],
            ['configuration' => 'light_9', 'location' => 'סלון'],
        ],
    ]);
    portal_test_expect(
        $switch9EmailLines === [
            'כמות מפסקי 9: 2',
            'מפסק 9 מס׳ 1: 2 תריסים ו-2 תאורות | מיקום: כניסה',
            'מפסק 9 מס׳ 2: 9 לתאורה בלבד | מיקום: סלון',
        ],
        'Per-unit switch 9 email details are wrong.'
    );
    portal_test_expect(
        portal_handover_issue_label('electrical') === 'תקלת חשמל'
        && portal_handover_issue_label('cabling') === 'תקלת כבילה'
        && portal_handover_issue_label('contractor') === 'בעיית קבלנים (טיח או קופסא שבורה)'
        && portal_handover_issue_email_lines([
            'issues' => [['type' => 'electrical'], ['type' => 'contractor']],
        ]) === [
            'מספר תקלות שצולמו בדירה: 2',
            'תקלה מס׳ 1: תקלת חשמל',
            'תקלה מס׳ 2: בעיית קבלנים (טיח או קופסא שבורה)',
        ],
        'Apartment issue labels or email details are wrong.'
    );
    portal_test_expect(
        portal_handover_photo_keys([
            'photos' => [
                'switch_10' => ['storage_name' => 'switch-10.png'],
                'controller' => ['storage_name' => 'controller.png'],
                'switch_2' => ['storage_name' => 'switch-2.png'],
                'switch_1' => ['storage_name' => 'switch-1.png'],
                'issue_10' => ['storage_name' => 'issue-10.png'],
                'issue_2' => ['storage_name' => 'issue-2.png'],
                'issue_1' => ['storage_name' => 'issue-1.png'],
                'untrusted' => ['storage_name' => 'ignored.png'],
            ],
        ]) === ['controller', 'switch_1', 'switch_2', 'switch_10', 'issue_1', 'issue_2', 'issue_10'],
        'Tenant handover photo keys were not filtered and ordered correctly.'
    );
    $workStats = portal_work_report_stats([
        ['type' => 'installation', 'outcome' => 'completed', 'employee' => ['name' => 'Test Worker', 'email' => 'worker@i-feel.co.il'], 'attachments' => [[], []]],
        ['type' => 'service', 'outcome' => 'follow_up', 'employee' => ['name' => 'Test Worker', 'email' => 'worker@i-feel.co.il'], 'attachments' => [[]]],
    ]);
    portal_test_expect(
        ($workStats['worker@i-feel.co.il']['total'] ?? 0) === 2
        && ($workStats['worker@i-feel.co.il']['installations'] ?? 0) === 1
        && ($workStats['worker@i-feel.co.il']['service'] ?? 0) === 1
        && ($workStats['worker@i-feel.co.il']['follow_up'] ?? 0) === 1
        && ($workStats['worker@i-feel.co.il']['attachments'] ?? 0) === 3,
        'Work report statistics are wrong.'
    );
    $mimePayload = portal_mail_payload('Receipt attached', [[
        'path' => $repositoryRoot . '/tests/staff-expenses/fixtures/receipt.pdf',
        'name' => 'receipt.pdf',
        'mime' => 'application/pdf',
        'size' => 100,
    ]]);
    portal_test_expect(
        str_contains(implode("\n", $mimePayload['headers']), 'multipart/mixed')
        && str_contains($mimePayload['body'], 'Content-Type: application/pdf')
        && str_contains($mimePayload['body'], 'filename="receipt.pdf"'),
        'PDF attachment MIME payload was not generated.'
    );
    $loginMailPayload = portal_mail_payload(
        'Open https://i-feel.co.il/staff-expenses/?login_token=test',
        [],
        '<p><a href="https://i-feel.co.il/staff-expenses/?login_token=test">Login</a></p>'
    );
    portal_test_expect(
        str_contains(implode("\n", $loginMailPayload['headers']), 'multipart/alternative')
        && str_contains($loginMailPayload['body'], 'Content-Type: text/html')
        && str_contains($loginMailPayload['body'], 'login_token=test'),
        'Magic-link email did not include HTML and plain-text alternatives.'
    );
    portal_test_expect(
        count(portal_attachment_batches([
            ['size' => 12 * 1024 * 1024],
            ['size' => 12 * 1024 * 1024],
        ])) === 2,
        'Large email attachments were not split into safe batches.'
    );

    // ===== טופס פיקוח באתר =====
    portal_test_expect(
        portal_supervision_customer_key_slug('43612') === '43612'
        && portal_supervision_customer_key_slug('../../etc/passwd') === 'etc-passwd'
        && preg_match('/^k[a-f0-9]{16}$/', portal_supervision_customer_key_slug('לקוח פרטי')) === 1,
        'Supervision customer keys were not converted into safe storage slugs.'
    );
    $_POST['sv_inspector_name'] = 'שם מזויף מהטופס';
    portal_test_expect(
        portal_supervision_inspector_name(['display_name' => 'מפקח מחובר', 'username' => 'worker']) === 'מפקח מחובר'
        && portal_supervision_inspector_name(['display_name' => '', 'username' => 'worker']) === 'worker',
        'Supervision inspector identity was not derived from the authenticated portal user.'
    );
    unset($_POST['sv_inspector_name']);

    $supervisionId = portal_new_supervision_id();
    portal_test_expect(
        portal_supervision_valid_id($supervisionId)
        && !portal_supervision_valid_id('SV-bad')
        && str_contains(portal_supervision_dir('43612', $supervisionId), 'supervision'),
        'Supervision report identifiers or storage paths are not validated.'
    );
    $supervisionTraversalBlocked = false;
    try {
        portal_supervision_dir('../escape', $supervisionId);
    } catch (Throwable $supervisionPathError) {
        $supervisionTraversalBlocked = true;
    }
    portal_test_expect($supervisionTraversalBlocked, 'Supervision storage path allowed directory traversal.');

    $_POST['sv_finding_description'] = [0 => 'חסר שרוול לתריס בחדר שינה', 1 => ''];
    $_POST['sv_finding_severity'] = [0 => 'blocker', 1 => 'medium'];
    $_POST['sv_finding_owner'] = [0 => 'קבלן חשמל'];
    $_POST['sv_finding_due'] = [0 => '2026-09-10'];
    $supervisionFindings = portal_supervision_collect_findings();
    portal_test_expect(
        count($supervisionFindings) === 1
        && $supervisionFindings[0]['severity'] === 'blocker'
        && $supervisionFindings[0]['due_date'] === '2026-09-10',
        'Supervision findings were not collected correctly.'
    );

    $_POST['sv_status'] = ['knx_green_continuous' => 'fix', 'knx_conduits' => 'ok', 'not_a_real_item' => 'ok'];
    $_POST['sv_note'] = ['knx_green_continuous' => 'חיבור חשוף בארון'];
    $supervisionChecklist = portal_supervision_collect_checklist();
    portal_test_expect(
        ($supervisionChecklist['knx_green_continuous']['status'] ?? '') === 'fix'
        && ($supervisionChecklist['knx_conduits']['status'] ?? '') === 'ok'
        && !isset($supervisionChecklist['not_a_real_item'])
        && !isset($supervisionChecklist['sec_entry_camera']),
        'Supervision checklist filtering did not keep only real, marked items.'
    );
    foreach (['sv_status', 'sv_note', 'sv_finding_description', 'sv_finding_severity', 'sv_finding_owner', 'sv_finding_due'] as $supervisionKey) {
        unset($_POST[$supervisionKey]);
    }

    $supervisionReport = [
        'id' => $supervisionId,
        'customer_key' => '43612',
        'customer_key_slug' => '43612',
        'customer_name' => 'יגאל שמיע',
        'customer_email' => 'customer@example.com',
        'site_address' => 'מאה ושישים 13 רעננה',
        'type' => 'infrastructure',
        'visit_date' => '2026-08-27',
        'result' => 'not_approved',
        'summary' => 'יש להשלים שרוולים לפני יציקה.',
        'next_visit' => '2026-09-03',
        'checklist' => ['knx_green_continuous' => ['status' => 'fix', 'note' => 'חיבור חשוף בארון']],
        'changes' => 'נוספה טלוויזיה ליד הבריכה — שני צינורות עד לריכוז.',
        'findings' => $supervisionFindings,
        'attachments' => [],
        'inspector' => ['name' => 'מפקח מחובר', 'email' => 'worker@i-feel.co.il', 'phone' => ''],
    ];
    $supervisionInternal = portal_supervision_internal_body($supervisionReport);
    portal_test_expect(
        str_contains($supervisionInternal, '43612')
        && str_contains($supervisionInternal, 'חיבור חשוף בארון')
        && str_contains($supervisionInternal, 'חוסם המשך עבודה')
        && str_contains($supervisionInternal, portal_supervision_type_label('infrastructure')),
        'Supervision internal email is missing the customer key, checklist or findings.'
    );
    $supervisionCustomerHtml = portal_supervision_customer_html($supervisionReport);
    portal_test_expect(
        str_contains($supervisionCustomerHtml, 'יגאל שמיע')
        && !str_contains($supervisionCustomerHtml, 'חיבור חשוף בארון')
        && str_contains(portal_supervision_customer_body($supervisionReport), '2026-09-03'),
        'Supervision customer summary exposed internal notes or missed the follow-up date.'
    );

    $supervisionMondayItem = [
        'id' => '11513103398',
        'name' => 'יגאל שמיע',
        'column_values' => [
            ['id' => '______9', 'text' => '43612'],
            ['id' => 'location7', 'text' => 'מאה ושישים 13 רעננה'],
            ['id' => 'link', 'text' => 'https://www.dropbox.com/scl/fo/customer'],
            ['id' => 'link_to_______________________', 'text' => null, 'linked_item_ids' => ['11648392851', 'not-an-id']],
        ],
    ];
    $supervisionMondayCustomer = portal_supervision_monday_customer_fields($supervisionMondayItem);
    portal_test_expect(
        IFEEL_SUPERVISION_CUSTOMER_KEY_COLUMN === '______9'
        && $supervisionMondayCustomer['customer_key'] === '43612'
        && $supervisionMondayCustomer['address'] === 'מאה ושישים 13 רעננה'
        && portal_supervision_monday_linked_ids($supervisionMondayItem, 'link_to_______________________') === ['11648392851'],
        'Supervision Monday customer mapping is wrong.'
    );
    portal_test_expect(
        portal_supervision_customer_name_matches('  יגאל   שמיע ', 'יגאל שמיע')
        && !portal_supervision_customer_name_matches('יגאל שמיע', 'יגאל שרייבר'),
        'Supervision exact customer-name matching is wrong.'
    );

    $vendorToken = str_repeat('a', 64);
    $vendorRecord = ['vendorEvidenceTokenHash' => hash('sha256', $vendorToken), 'vendorEvidenceExpiresAt' => 200];
    portal_test_expect(mcohome_evidence_token_valid($vendorRecord, $vendorToken, 100), 'Valid manufacturer token rejected.');
    portal_test_expect(!mcohome_evidence_token_valid($vendorRecord, $vendorToken, 200), 'Expired manufacturer token accepted.');
    portal_test_expect(!mcohome_evidence_token_valid($vendorRecord, str_repeat('b', 64), 100), 'Wrong manufacturer token accepted.');
    portal_test_expect(!mcohome_evidence_token_valid([], $vendorToken, 100), 'Legacy evidence without token must remain private.');
    portal_test_expect(mcohome_evidence_range('bytes=2-5', 10) === [2, 5], 'Video byte range failed.');
    portal_test_expect(mcohome_evidence_range('bytes=-3', 10) === [7, 9], 'Video suffix range failed.');
    portal_test_expect(mcohome_evidence_range('bytes=10-', 10) === null, 'Out-of-bounds video range accepted.');
    portal_test_expect(mcohome_evidence_range('bytes=0-2,5-7', 10) === null, 'Multiple byte ranges must be rejected.');
    portal_json_write(mcohome_connection_file(), ['url' => 'https://example.com/exec', 'secret' => str_repeat('c', 64), 'owner' => 'oren@i-feel.co.il', 'verifiedAt' => '2026-10-14']);
    portal_test_expect(mcohome_gateway_config() === null, 'Non-Google gateway must be rejected.');
    portal_test_expect(mcohome_request_gateway(['url' => 'https://example.com/exec', 'secret' => 'private'], ['action' => 'health'])['status'] === 'invalid_config', 'Gateway SSRF filter failed.');
    $testGateway = ['url' => 'https://script.google.com/macros/s/' . str_repeat('A', 30) . '/exec', 'secret' => str_repeat('c', 64), 'owner' => 'oren@i-feel.co.il', 'verifiedAt' => '2026-10-14'];
    portal_json_write(mcohome_connection_file(), $testGateway);
    portal_test_expect(mcohome_gateway_config() === ['url' => $testGateway['url'], 'secret' => $testGateway['secret']], 'Verified private portal gateway configuration failed.');
    portal_json_write(mcohome_connection_file(), []);
    $videoEventId = 'MCO-20261014-100005-F3EFC4';
    $videoFixture = ['stored' => str_repeat('d', 32) . '.mp4', 'mime' => 'video/mp4', 'name' => 'fault.mp4', 'size' => 3];
    portal_ensure_directory(dirname(mcohome_media_path($videoEventId, $videoFixture)));
    file_put_contents(mcohome_media_path($videoEventId, $videoFixture), 'abc');
    $videoAttachments = mcohome_email_attachments(['eventId' => $videoEventId, 'media' => [$videoFixture]]);
    portal_test_expect(count($videoAttachments) === 1 && $videoAttachments[0]['mime'] === 'video/mp4', 'Server mail must attach short fault videos before Google activation.');

    $readiness = portal_readiness_report();
    portal_test_expect(
        (bool) ($readiness['ready'] ?? false),
        'Readiness failed: ' . implode(',', $readiness['failed'] ?? [])
    );

    require_once $repositoryRoot . '/public/staff-expenses/_staff_documents.php';
    $docOwner = ['email'=>'unit@example.invalid', 'name'=>'Example'];
    $docUser = ['role'=>'employee','auth_method'=>'company_email_code','email'=>$docOwner['email']];
    portal_test_expect(staff_doc_access($docUser,$docOwner), 'Owner can read');
    portal_test_expect(!staff_doc_access($docUser,$docOwner,true), 'No employee writes');
    portal_test_expect(!staff_doc_access(array_replace($docUser,['email'=>'other@example.invalid']),$docOwner), 'Cross-user access denied');
    portal_test_expect(!staff_doc_access(array_replace($docUser,['auth_method'=>'']),$docOwner), 'Unverified login denied');
    portal_test_expect(staff_doc_access(['role'=>'admin'],$docOwner,true), 'Admin upload allowed');
    portal_test_expect(staff_doc_key($docOwner) !== staff_doc_key(array_replace($docOwner,['name'=>'Other'])), 'Reassigned account separated');
    portal_test_expect(staff_doc_expiry(date('Y-m-d',strtotime('+30 days'))) !== '', '30-day reminder');
    portal_test_expect(staff_doc_expiry(date('Y-m-d',strtotime('+31 days'))) === '', 'Outside reminder period');
    portal_test_expect(staff_doc_expiry(date('Y-m-d',strtotime('-1 day'))) !== '', 'Expired warning');
    portal_remove_tree($storagePath);
    fwrite(STDOUT, "Staff expenses unit checks passed.\n");
} catch (Throwable $error) {
    portal_remove_tree($storagePath);
    fwrite(STDERR, "Staff expenses unit checks failed: " . $error->getMessage() . "\n");
    exit(1);
}


