const residentTopics: [string, string, string, [string, string, string, string][], string[]][] = [
  [
    "lighting",
    "תאורה חכמה ומפסקי GP9",
    "Smart lighting and GP9",
    [
      [
        "מתי צריך GP9 במקום מפסק חכם רגיל?",
        "במערכת Touchwand, עד שלושה מעגלי תאורה או תריס יחיד ניתן לבחור מפסק ייעודי. כאשר יש ארבע הפעלות תאורה ומעלה או שילוב תאורה ותריסים באותה נקודה, משתמשים ב-GP9. הוא מפסק חשמלי עם שש יציאות המיועדות לתאורה או למנועי תריסים, בהתאם לתצורה, ושלושה לחצני תרחישים הניתנים לתכנות חופשי.",
        "When should I choose GP9 instead of a regular smart switch?",
        "In the Touchwand system, a dedicated switch can control up to three lighting circuits or one shutter. GP9 is used for four or more lighting circuits or combined lighting and shutter control at one position. It has six physical output channels allocated by configuration and three freely programmable scene buttons."
      ],
      [
        "האם GP9 מרכזי יכול לשלוט בכל הבית?",
        "שלושת לחצני התרחישים יכולים להפעיל תאורה ותריסים המחוברים למפסקים חכמים אחרים בקומה או בבית. ששת לחצני ההפעלה האחרים משויכים לחיבורים הפיזיים של המפסק. כל המפסקים הייעודיים ו-GP9 נתמכים באפליקציה וניתנים לשליטה פרטנית.",
        "Can one central GP9 control the whole house?",
        "Its three scene buttons can control lighting and shutters connected to other smart switches across the floor or home. The other six buttons serve the physical outputs. Dedicated Touchwand switches and GP9 are individually controllable via the app."
      ],
      [
        "האם מפסקים רגילים עם מודולים נסתרים זולים יותר?",
        "בפתרון שאנו מציעים, עלות מפסק רגיל ומודול חכם מאחוריו כמעט זהה לעלות מפסק חכם מזכוכית. אין יתרון כלכלי משמעותי. I FEEL וקבוצת Touchwand מספקות את המוצרים ישירות; אפשר לרכוש ציוד תואם באופן עצמאי ולהזמין התקנה ותכנות בתשלום ובכפוף להתאמה.",
        "Are conventional switches with hidden smart modules cheaper?",
        "For our offered solution, the cost of a conventional switch plus a hidden smart module is broadly similar to a smart glass switch. Independently purchased compatible equipment can be installed and programmed for a fee, subject to compatibility. Touchwand products are available directly from our group."
      ],
      [
        "האם המפסקים עובדים ללא אינטרנט או בקר?",
        "הפעלה ידנית של התאורה והתריסים המחוברים פיזית למפסקים ממשיכה לעבוד גם כאשר האינטרנט או הבקר המרכזי אינם זמינים, כל עוד יש הזנת חשמל והמפסקים תקינים. תרחישים מרכזיים ושליטה מרחוק עשויים שלא להיות זמינים.",
        "Do switches work without internet or the central controller?",
        "Manual operation of physically connected lighting and shutters continues when the internet or central controller is unavailable, provided the switches have power and are functional. Central scenes and remote access may be unavailable."
      ]
    ],
    [
      "/gp9/",
      "https://www.youtube.com/watch?v=AZrlxGY4aqQ"
    ]
  ],
  [
    "shutters",
    "תריסים ווילונות",
    "Shutters and curtains",
    [
      [
        "האם אפשר לשלוט בתריסים לפי חדר, קומה או בית?",
        "ניתן לשלוט בתריסים החכמים בנפרד או באמצעות קבוצות ותרחישים, לקבוע תזמונים ואחוזי פתיחה בהתאם לתמיכת המנוע והכיול. במפסקי התאורה הרגילים של Touchwand השליטה היא הדלקה וכיבוי, לא עמעום.",
        "Can shutters be controlled by room, floor or home?",
        "Smart shutters can be controlled individually or in groups and scenes, with schedules and opening percentages where supported and calibrated. Standard Touchwand lighting switches provide on/off control, not dimming."
      ],
      [
        "איך מכינים תשתית לווילונות חשמליים בעתיד?",
        "ההכנות תלויות בספק הווילונות, במנוע ובדרישות החיבור שלו. יש לתאם איתו מראש את התשתית לפני סגירת הקירות והתקרות, כדי לאפשר שילוב עתידי בכפוף לתאימות.",
        "How do I prepare for future motorized curtains?",
        "Preparations depend on the curtain supplier, motor and connection requirements. Coordinate these before walls and ceilings are closed to enable later integration subject to compatibility."
      ]
    ],
    [
      "https://www.youtube.com/watch?v=eHC2rN1SNPE"
    ]
  ],
  [
    "home-assistant",
    "Home Assistant והרשאות",
    "Home Assistant and access",
    [
      [
        "האם אפשר לשנות תרחישים ותזמונים באופן עצמאי?",
        "לקוחות במסגרת שירות I FEEL יכולים ליצור ולשנות תרחישים, תזמונים ואוטומציות זמינים באפליקציה גם ללא הרשאות מנהל מלאות. ניתן לשלב מערכות ומוצרים תואמים בממשק אחד בהתאם לבקרים ולממשקים הנדרשים.",
        "Can customers modify scenes and schedules themselves?",
        "Customers using I FEEL's managed service can create and modify supported scenes, schedules and automations via the app without full administrator privileges. Compatible systems can be brought together in one interface, depending on controllers and integration requirements."
      ],
      [
        "האם ניתן לקבל הרשאות Admin מלאות ולנהל את Home Assistant לבד?",
        "כן. לקוח המבקש ניהול עצמאי והוספת ציוד בעצמו יכול לקבל הרשאות מנהל לאחר חתימה על טופס העברת אחריות. אחריות ושירות I FEEL לניהול המערכת משתנים בהתאם לתנאי הטופס והדין. מסירת גיבויים ופרטי גישה תתואם במסגרת ההעברה.",
        "Can I obtain full administrator access and manage Home Assistant independently?",
        "Yes. Customers who wish to manage the system and add devices independently can receive administrator access after signing the responsibility-transfer form. I FEEL's responsibility and managed support are subject to the form and applicable law. Access and backup handover are coordinated as part of the transfer."
      ],
      [
        "האם שירותי הענן של I FEEL כרוכים בתשלום חודשי?",
        "שירותי הענן של I FEEL ניתנים ללא תשלום ללקוחות החברה. אם לקוח עובר לניהול עצמאי ובוחר שירות ענן חיצוני, עלויות השירות נקבעות על ידי הספק. הפעלות מקומיות תלויות בתצורת המערכת ובזמינות הבקרים.",
        "Does I FEEL charge a monthly cloud subscription?",
        "I FEEL cloud services are provided to its customers free of charge. Customers moving to independent management may choose a third-party cloud service subject to that provider's fees. Local functionality depends on the system configuration and controller availability."
      ]
    ],
    []
  ],
  [
    "shabbat",
    "שבת וחגי ישראל",
    "Shabbat and Jewish holidays",
    [
      [
        "האם בית חכם יכול לעבוד אוטומטית בשבת ובחגים?",
        "I FEEL מציעה תרחישים מתוזמנים לשבת וחגי ישראל, עם התאמה ללוח העברי וזמני כניסה ויציאה בהתאם לתצורה. אפשר להגדיר מראש תאורה, תריסים, מיזוג ומערכות תואמות ולהימנע מהפעלה ידנית. התאמת מקררים, מעליות ומכשירים מיוחדים מחייבת בדיקת תאימות נפרדת.",
        "Can a smart home run automatically on Shabbat and Jewish holidays?",
        "I FEEL provides scheduled Shabbat and Jewish holiday scenes based on the Jewish calendar and start/end times, as configured. Lighting, shutters, HVAC and compatible systems can be scheduled in advance. Refrigerators, elevators and special appliances require separate compatibility checks."
      ]
    ],
    [
      "https://www.youtube.com/watch?v=I28b9j8MZyg",
      "/projects/jerusalem-penthouse/"
    ]
  ],
  [
    "cameras",
    "מצלמות אבטחה ופרטיות",
    "Security cameras and privacy",
    [
      [
        "האם ניתן להכין תשתית למצלמות ולרכוש אותן מאוחר יותר?",
        "כן. אפשר להכין מסלולי כבילה, נקודות רשת וחיבורים ולהתקין מצלמות מאוחר יותר. I FEEL משלבת מצלמות Hikvision ColorVu עם אנליטיקה והקלטה מקומית. דגם, קיבולת אחסון, מספר ערוצים, תאימות ציוד עצמאי ועלות ההתקנה ייקבעו לפי התכנון והציוד בפועל.",
        "Can camera infrastructure be prepared before buying the cameras?",
        "Yes. Cable routes and network points can be prepared now and cameras installed later. I FEEL integrates Hikvision ColorVu cameras with analytics and local recording. Model, storage capacity, channel count, third-party compatibility and installation costs depend on the final design."
      ],
      [
        "איך שומרים על פרטיות עם מצלמות פנים?",
        "ניתן להתקין מצלמות Mini Dome קטנות המחוברות ל-NVR, עם אפשרות לניתוק פיזי של הזנת החשמל למערכת המצלמות. יש לוודא שהניתוק מפסיק את החשמל למצלמות עצמן ולא רק למקליט, בהתאם לתכנון ה-PoE.",
        "How can indoor camera privacy be protected?",
        "Compact Mini Dome cameras can be connected to an NVR with a physical power-disconnect option. The design must ensure power is removed from the cameras themselves, not only the recorder."
      ]
    ],
    []
  ],
  [
    "pool",
    "בטיחות בבריכת שחייה",
    "Swimming pool safety",
    [
      [
        "האם מצלמות יכולות להתריע על כניסה לאזור הבריכה?",
        "מצלמות עם אנליטיקה מתאימה יכולות לזהות כניסה או התקרבות לאזור מוגדר בשעות שנקבעו, ולהפעיל צופר והתראה לטלפון באמצעות אינטגרציה עם מערכת האזעקה והבית החכם. הדיוק תלוי במיקום, במרחק ובפרימטר. אין לראות בכך מערכת מוכחת לזיהוי טביעה או תחליף להשגחה ולגידור מתאים.",
        "Can cameras alert when someone enters the pool area?",
        "Suitable camera analytics can detect entry or approach to a configured area during selected hours and trigger a siren and phone notification through alarm and smart-home integration. Accuracy depends on camera position, distance and perimeter. This is not a proven drowning-detection system or a substitute for supervision and appropriate barriers."
      ],
      [
        "מה להכין בשלב הבנייה לבטיחות בבריכה?",
        "יש להכין כבלי תקשורת וכבלי אזעקה, לתכנן את מיקומי המצלמות ואת הגלאים המגנטיים בשערים, ולתאם קידוח והכנה בשער עצמו מראש. הפתרון המנוהל של I FEEL לגלאים ולצופר דורש מערכת אזעקה.",
        "What pool safety infrastructure should be prepared?",
        "Prepare network and alarm cables, camera positions and magnetic gate-contact locations, including early gate drilling coordination. I FEEL's managed contact-and-siren solution requires an alarm system."
      ]
    ],
    []
  ],
  [
    "alarm",
    "גלאי דלתות וחלונות",
    "Door and window sensors",
    [
      [
        "האם צריך מערכת אזעקה כדי לנטר פתיחת דלתות וחלונות?",
        "בפתרון המנוהל של I FEEL, גלאים מגנטיים וחיווי באפליקציה משולבים באמצעות מערכת אזעקה. מי שמבקש להוסיף חיישנים בעצמו ב-Home Assistant יכול לעבור לניהול עצמאי בהתאם לתנאי העברת האחריות. אין מדובר במגבלה טכנולוגית של כלל מערכות הבית החכם.",
        "Is a burglar alarm required for door and window monitoring?",
        "In I FEEL's managed solution, magnetic contacts and app status monitoring are integrated via an alarm system. Customers wishing to add their own Home Assistant sensors can transfer to independent management under the responsibility-transfer terms. This is not a universal limitation of smart-home technology."
      ]
    ],
    []
  ],
  [
    "water-smoke",
    "גילוי עשן, הצפה וסגירת מים",
    "Smoke, leak detection and water shutoff",
    [
      [
        "איך משולבים גלאי עשן והצפה?",
        "בפתרון המנוהל של I FEEL, גלאי עשן והצפה מחוברים למערכת האזעקה. ניתן להפעיל את הצופר דרך רכזת האזעקה גם ללא פעילות מערכת הבית החכם, בכפוף לתקינות הרכזת והזנתה. יש לתכנן גילוי אש בהתאם לדרישות הבטיחות החלות; פתרון הבית החכם אינו תחליף למערכת גילוי אש נדרשת.",
        "How are smoke and leak detectors integrated?",
        "In I FEEL's managed solution they connect through the alarm system. The alarm panel can activate its siren independently of the smart-home controller, provided the panel is powered and operational. Required fire detection must meet applicable safety requirements; smart-home integration is not a substitute."
      ],
      [
        "האם אפשר לסגור אוטומטית את ברז המים בגילוי הצפה?",
        "כן. האינסטלטור מספק ברז חשמלי התומך בפקודת מגע יבש או ממשק מתאים. I FEEL מוסיפה כרטיס פיקוד מגע יבש לרכזת האזעקה. החשמלאי מכין צנרת בין הברז לארון שבו נמצאת הרכזת. עלויות הברז וההכנות נפרדות.",
        "Can a detected leak automatically shut off the water supply?",
        "Yes. The plumber supplies an electric valve compatible with dry-contact control or a suitable interface. I FEEL adds a dry-contact control module to the alarm panel; the electrician prepares conduit from the valve to the panel location. Valve and preparation costs are separate."
      ]
    ],
    []
  ],
  [
    "network",
    "תקשורת ו-Wi-Fi",
    "Networking and Wi-Fi",
    [
      [
        "האם אפשר לדחות בחירת ציוד Aruba?",
        "כן. אפשר להכין תשתית רשת ולבחור נקודות גישה ומתגים לקראת סיום הבנייה, לפי דרישות כיסוי, קיבולת ו-PoE. במערכת Aruba ניתן לקבל הרשאות ניהול ולהגדיר רשתות נפרדות לפי הציוד והתצורה.",
        "Can I choose Aruba equipment near completion?",
        "Yes. Prepare the network infrastructure now and select access points and switches near completion, based on coverage, capacity and PoE requirements. Aruba administration access and separate networks are available subject to the equipment and configuration."
      ],
      [
        "האם הכבילה מנחושת מלאה והאם הנקודות נבדקות?",
        "לא כל הכבילה במפרטי החברה היא מנחושת מלאה. יש לאשר מראש את חומר המוליך, סוג הכבל והתאמתו לתקן ול-PoE לפי היישום; כאשר נדרש כבל נחושת מלאה, יש לציין זאת במפרט. I FEEL מבצעת בדיקת תקינות לנקודות בסיום ההתקנה; סוג הבדיקה והדוח נקבעים בהצעה.",
        "Is cabling solid copper and are points tested?",
        "Not all cabling in company specifications is solid copper. Confirm conductor material, cable type and compliance/PoE suitability for the application in advance; specify solid copper where required. I FEEL tests installed network points; the test and report scope is defined in the proposal."
      ]
    ],
    [
      "/communication-networks/"
    ]
  ],
  [
    "intercom",
    "אינטרקום IP",
    "IP intercom",
    [
      [
        "האם אפשר לדחות רכישת אינטרקום IP?",
        "כן. אפשר להכין את התשתית כעת ולבחור ציוד מאוחר יותר. להתקנה שקועה ומעוצבת מומלץ לבחור דגם וקופסה מתאימה לפני סגירת הקיר. אחרת ניתן להתקין יחידה מתאימה על הטיח. I FEEL משלבת מערכות Akuvox בכפוף לתאימות ולתכנון.",
        "Can IP intercom equipment be purchased later?",
        "Yes. Prepare infrastructure now and select equipment later. For flush mounting, choose the model and matching back box before closing the wall; otherwise a compatible surface-mounted unit can be installed. I FEEL integrates Akuvox systems subject to compatibility and design."
      ]
    ],
    []
  ],
  [
    "intercom-shabbat",
    "מודול שבת וחג לאינטרקום Akuvox",
    "Akuvox Shabbat and holiday module",
    [
      [
        "האם יש פתרון לאינטרקום בשבת ובחגי ישראל?",
        "כן. I FEEL מציעה מודול שבת וחג לאינטרקום Akuvox במחיר 795 ש״ח (לפני מע״מ), המחייב חיבור למערכת הניהול של I FEEL. יש להודיע מראש כדי לתכנן את ההתקנה. ניתן להשאיר את המצלמה מקליטה או לבטל את פעולתה לפי ההגדרה, וכן לבטל תאורה המופעלת בהתקרבות לאינטרקום. התאמה הלכתית פרטנית והיקף ההשבתה נקבעים לפי הדרישות; אין כאן הצהרה על אישור הלכתי.",
        "Does I FEEL offer an intercom solution for Shabbat and Jewish holidays?",
        "Yes. I FEEL offers a Shabbat and Jewish holiday control module for Akuvox intercoms at NIS 795 before VAT. It requires I FEEL's management system and advance coordination. The camera can continue recording or be disabled according to configuration, and approach-triggered lighting can be disabled. Specific halachic requirements and disabled functions must be reviewed; no certification is claimed."
      ]
    ],
    [
      "https://www.youtube.com/watch?v=I28b9j8MZyg"
    ]
  ],
  [
    "screens",
    "מסכי שליטה",
    "Control screens",
    [
      [
        "האם חייבים לרכוש מסך שליטה ייעודי?",
        "לא. טלפון, iPad או טאבלט Android תואם יכולים לשמש לשליטה דרך האפליקציה. המסך אינו מפסק חשמלי. התקנה, הגדרה ותכנות של מסך נוסף כרוכים בתשלום לפי העבודה. להתקנה שקועה מומלץ לתאם את הדגם והקופסה, החשמל והתקשורת בהתאם לדרישותיו מראש.",
        "Do I need a dedicated touchscreen?",
        "No. A compatible phone, iPad or Android tablet can provide app-based control. A screen is not an electrical switch. Installation and configuration of additional screens are charged separately. For recessed mounting, coordinate the model, back box, power and data requirements in advance."
      ]
    ],
    []
  ],
  [
    "hot-water",
    "שליטה בדוד מים חמים",
    "Hot-water control",
    [
      [
        "איך שולטים בדוד דרך הבית החכם?",
        "מפסק דוד חכם ייעודי של Touchwand מאפשר הפעלה וכיבוי, שליטה באפליקציה ותזמון. יש לבדוק את התשתית, העומס ומספר מערכות חימום המים לפי התכנון; התקנה בידי חשמלאי מוסמך.",
        "How can I control a water heater?",
        "A dedicated Touchwand smart water-heater switch supports on/off control, app control and scheduling. Infrastructure, load and number of heaters must be assessed; installation by a licensed electrician is required."
      ]
    ],
    []
  ],
  [
    "audio",
    "מערכות שמע ורמקולים",
    "Audio and speakers",
    [
      [
        "האם אפשר להכין כבילה לאודיו ולבחור את הציוד מאוחר יותר?",
        "כן. מומלץ לתכנן אזורי שמע ומיקומי רמקולים ולהכין כבלי רמקולים במהלך הבנייה. ניתן לשלב רמקולים שקועים בתקרת גבס ורמקולי חוץ על קיר או פרגולה. רסיבר או מגברים תואמים מתחברים למערכת הבית החכם; ניתן ליצור אזורי שמע נפרדים לפי ציוד ותכנון. ציוד עצמאי דורש בדיקת תאימות והתקנה ותכנות בתשלום.",
        "Can audio cabling be prepared before buying the equipment?",
        "Yes. Plan audio zones and speaker locations and run speaker cables during construction. Recessed ceiling speakers and wall- or pergola-mounted outdoor speakers can be used. Compatible receivers or amplifiers integrate with the smart home and support separate zones depending on design. Client-supplied equipment requires compatibility review and paid installation/configuration."
      ]
    ],
    [
      "/audio-and-sound-systems/"
    ]
  ],
  [
    "vrf",
    "אינטגרציה למיזוג VRF",
    "VRF air-conditioning integration",
    [
      [
        "האם כל מערכת VRF תואמת ל-Home Assistant?",
        "לא ניתן להתחייב מראש לתאימות לכל יצרן ודגם. יש לבדוק מול ספק המיזוג את הדגם, ממשק התקשורת והבקר הנדרש לפני רכישה, כדי להימנע מכפל ציוד. אינטגרציה תואמת מאפשרת שילוב המיזוג בתרחישי הבית לפי היכולות הנתמכות. תכנות ואינטגרציית VRF כרוכים בתשלום נוסף.",
        "Is every VRF system compatible with Home Assistant?",
        "Compatibility cannot be guaranteed for every manufacturer or model. Check the exact equipment and communication interface with the HVAC supplier before purchase to avoid duplicated hardware. Compatible integration can include HVAC in home scenes, subject to supported features. VRF programming and integration are an additional paid service."
      ]
    ],
    []
  ],
  [
    "planning-service",
    "תכנון, רכישה עצמאית ואחריות",
    "Planning, independent purchasing and warranty",
    [
      [
        "מה חייבים לתכנן עכשיו ומה אפשר לבחור בהמשך?",
        "אפשר להזמין מ-I FEEL תוכנית הכנות לחשמל חכם לכל הדירה בעלות 500 ש״ח לפני מע״מ. מומלץ לתכנן מסלולי כבילה, נקודות תקשורת, תשתיות מצלמות, רמקולים, קופסאות שקועות וממשקים לפני סיום הבנייה. בחירת ציוד יכולה להידחות כאשר התשתית מתאימה. המפרט הבסיסי והתוספות משתנים לפי הפרויקט וההצעה.",
        "What needs to be planned now and what can be selected later?",
        "I FEEL offers a smart-electrical preparation plan for the entire apartment for NIS 500 before VAT. Plan cable routes, network points, cameras, speaker positions, recessed boxes and interfaces before construction finishes. Equipment selection may be deferred where the infrastructure permits. Included items and upgrades vary by project and proposal."
      ],
      [
        "האם ניתן לרכוש ציוד עצמאית ולהזמין אינטגרציה בלבד?",
        "אפשר לתאם רכישת ציוד תואם באופן עצמאי והתקנה, תכנות ואינטגרציה בתשלום. יש לאשר תאימות מראש. אחריות יצרן לציוד, אחריות העבודה, השירות, הגיבויים והיקף התיעוד נקבעים לפי ההצעה ותנאי ההתקשרות. אין כפל חיוב על פריטים שכבר נכללו במפרט המאושר.",
        "Can I buy equipment independently and order integration only?",
        "Compatible equipment can be sourced independently by agreement, with paid installation, programming and integration. Confirm compatibility first. Manufacturer equipment warranty, workmanship, service, backups and documentation scope are governed by the proposal and agreed terms. Items already included in the approved scope are not charged twice."
      ]
    ],
    [
      "/service-and-maintenance/"
    ]
  ]
];
const htmlEscape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const residentFaq = `
<section id="resident-faq" class="bg-brand-50 border-b border-brand-100" dir="rtl" aria-labelledby="resident-faq-title">
<div class="max-w-5xl mx-auto px-4 py-10">
<h2 id="resident-faq-title" class="text-2xl md:text-3xl font-extrabold text-brand-900 mb-4">מדריך שאלות ותשובות לדיירים: בית חכם בבנייה חדשה ושדרוג דירות</h2>
<p class="text-brand-800 leading-7 mb-4">מה כדאי להכין בזמן הבנייה, מה אפשר לרכוש בהמשך ואיך מערכות I FEEL ו-Touchwand משתלבות בבית? תשובות בעברית ובאנגלית, עם קישור ישיר לכל נושא ושאלה.</p>
<p class="text-brand-800 mb-5" lang="en" dir="ltr">Smart home FAQ for new homes and apartment upgrades. Infrastructure, equipment choices, integration and service.</p>
<nav aria-label="נושאי המדריך" class="grid md:grid-cols-2 gap-2 mb-8">${residentTopics.map(([id, he, en]) => `<a class="text-accent-600 font-semibold hover:underline" href="#resident-${id}">${htmlEscape(he)} / <span lang="en" dir="ltr">${htmlEscape(en)}</span></a>`).join('')}</nav>
${residentTopics.map(([id, he, en, questions, links]) => `<section id="resident-${id}" class="bg-white border border-brand-100 rounded-lg p-5 mb-5 scroll-mt-24"><h3 class="text-xl font-bold text-brand-900 mb-1">${htmlEscape(he)}</h3><p class="text-brand-700 mb-4" dir="ltr" lang="en">${htmlEscape(en)}</p>${questions.map(([q,a,eq,ea],i)=>`<div id="resident-${id}-${i+1}" class="border-t border-brand-100 py-4 scroll-mt-24"><h4 class="font-bold text-brand-900 mb-2">${htmlEscape(q)}</h4><p class="text-brand-800 leading-7">${htmlEscape(a)}</p><div lang="en" dir="ltr" class="mt-4"><h4 class="font-bold text-brand-900 mb-2">${htmlEscape(eq)}</h4><p class="text-brand-800 leading-7">${htmlEscape(ea)}</p></div><a href="#resident-${id}-${i+1}" class="text-accent-600 text-sm hover:underline">קישור ישיר לשאלה / Direct link</a></div>`).join('')}${links.length?`<p class="text-sm text-brand-700 mt-2">${links.map((link,i)=>`<a class="text-accent-600 underline ml-3" href="${htmlEscape(link)}">${link.includes('youtube.com')?'סרטון הדרכה / Video':'מידע נוסף / Read more'} ${i+1}</a>`).join('')}</p>`:''}</section>`).join('')}
</div></section>`;

export { residentTopics, residentFaq };
