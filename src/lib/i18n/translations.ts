export type AppLanguage = "en" | "hi";

export interface TranslationBundle {
  appName: string;
  nav: {
    home: string;
    report: string;
    track: string;
    history: string;
    admin: string;
    review: string;
    insights: string;
    sectionMain: string;
    sectionAdmin: string;
    signOut: string;
    endGuest: string;
    clearing: string;
    collapse: string;
  };
  langToggleLabel: string;
  home: {
    title: string;
    subtitle: string;
    fileCta: string;
    fileHint: string;
    trackCta: string;
    trackHint: string;
    myComplaintsCta: string;
    myComplaintsHint: string;
    emergencyHeading: string;
    emergencyNote: string;
    privacyNote: string;
  };
  track: {
    title: string;
    subtitle: string;
    complaintIdLabel: string;
    complaintIdPlaceholder: string;
    trackingCodeLabel: string;
    trackingCodePlaceholder: string;
    checkButton: string;
    checkingButton: string;
    notFoundTitle: string;
    notFoundBody: string;
    invalidInput: string;
    timelineTitle: string;
    stepSubmitted: string;
    stepReview: string;
    stepResolved: string;
    stepSpam: string;
    category: string;
    location: string;
    submittedAt: string;
    updatedAt: string;
    resolvedAt: string;
    latestNote: string;
    helplinesTitle: string;
    privacyFootnote: string;
  };
  confirmation: {
    savedHeading: string;
    complaintIdLabel: string;
    trackingCodeLabel: string;
    trackingOnceWarning: string;
    copyBoth: string;
    copied: string;
    shareWhatsApp: string;
    downloadSlip: string;
    slipDownloaded: string;
    trackLink: string;
    viewMyComplaint: string;
    fileAnother: string;
    iccNoticeTitle: string;
    iccNoticeBody: string;
    raggingNoticeTitle: string;
    raggingNoticeBody: string;
    helplinesTitle: string;
    suggestedActions: string;
  };
  dpdp: {
    notice: string;
    consentLabel: string;
    consentError: string;
  };
}

export const TRANSLATIONS: Record<AppLanguage, TranslationBundle> = {
  en: {
    appName: "Campus Help",
    nav: {
      home: "Campus Help",
      report: "File a Complaint",
      track: "Track Complaint",
      history: "My Complaints",
      admin: "Admin",
      review: "Needs Review",
      insights: "Insights",
      sectionMain: "Student Help",
      sectionAdmin: "Admin",
      signOut: "Sign out",
      endGuest: "End guest session",
      clearing: "Clearing...",
      collapse: "Collapse menu",
    },
    langToggleLabel: "हिन्दी",
    home: {
      title: "Need help on campus?",
      subtitle:
        "File a safety or hostel complaint in minutes. No account needed, and you can stay anonymous.",
      fileCta: "File a Complaint",
      fileHint: "Step-by-step form. Supports English, Hindi, and Hinglish.",
      trackCta: "Track Complaint",
      trackHint: "Check status from any phone with your ID and tracking code.",
      myComplaintsCta: "My Complaints",
      myComplaintsHint: "View complaints you filed on this browser.",
      emergencyHeading: "Emergency numbers (tap to call)",
      emergencyNote:
        "Online complaints do not dispatch live responders. If someone is in danger, call first.",
      privacyNote:
        "Your complaints are private. No public dashboards or student details are shown here.",
    },
    track: {
      title: "Track Complaint",
      subtitle: "Enter your Complaint ID and private Tracking Code to check status from any phone.",
      complaintIdLabel: "Complaint ID",
      complaintIdPlaceholder: "e.g. CIR-2026-000001",
      trackingCodeLabel: "Tracking Code",
      trackingCodePlaceholder: "e.g. ABCD-EFGH-JKLM",
      checkButton: "Check status",
      checkingButton: "Checking...",
      notFoundTitle: "Complaint not found",
      notFoundBody:
        "Double-check both the Complaint ID and Tracking Code from your slip. If the complaint was deleted under retention rules, it will no longer appear.",
      invalidInput: "Enter your Complaint ID and full Tracking Code.",
      timelineTitle: "Status timeline",
      stepSubmitted: "Submitted",
      stepReview: "In review",
      stepResolved: "Resolved",
      stepSpam: "Closed as invalid",
      category: "Category",
      location: "Campus area",
      submittedAt: "Submitted",
      updatedAt: "Last updated",
      resolvedAt: "Resolved on",
      latestNote: "Latest update",
      helplinesTitle: "24x7 support helplines",
      privacyFootnote:
        "For your safety, this page never shows your name, phone number, or complaint text.",
    },
    confirmation: {
      savedHeading: "Complaint Saved",
      complaintIdLabel: "Complaint ID",
      trackingCodeLabel: "Tracking Code (shown once)",
      trackingOnceWarning:
        "Save this Tracking Code now. It is not stored anywhere readable and will NOT be shown again after you leave this screen.",
      copyBoth: "Copy ID & Code",
      copied: "Copied",
      shareWhatsApp: "Share to WhatsApp",
      downloadSlip: "Download Slip",
      slipDownloaded: "Receipt slip downloaded.",
      trackLink: "Track Complaint",
      viewMyComplaint: "My Complaints",
      fileAnother: "File another",
      iccNoticeTitle: "Confidential ICC review",
      iccNoticeBody:
        "Sexual harassment complaints are always routed for confidential human review under Internal Complaints Committee (ICC) process. You may also call the Women's Helpline (181) anytime.",
      raggingNoticeTitle: "Confidential Anti-Ragging review",
      raggingNoticeBody:
        "Ragging complaints always go directly to human review. You can also call the 24x7 UGC Anti-Ragging Helpline at 1800-180-5522.",
      helplinesTitle: "24x7 Helplines (tap to call)",
      suggestedActions: "Suggested next steps",
    },
    dpdp: {
      notice:
        "Privacy (DPDP): Only the details you submit are used to handle your complaint. If you attach a photo, only a short text summary is stored.",
      consentLabel: "I understand how my complaint details will be stored and reviewed.",
      consentError: "Please tick the privacy confirmation box before submitting.",
    },
  },
  hi: {
    appName: "कैंपस हेल्प",
    nav: {
      home: "कैंपस हेल्प",
      report: "शिकायत दर्ज करें",
      track: "शिकायत स्थिति",
      history: "मेरी शिकायतें",
      admin: "एडमिन",
      review: "समीक्षा बाकी",
      insights: "इनसाइट्स",
      sectionMain: "छात्र सहायता",
      sectionAdmin: "एडमिन",
      signOut: "साइन आउट",
      endGuest: "गेस्ट सेशन बंद करें",
      clearing: "हट रहा है...",
      collapse: "मेनू छोटा करें",
    },
    langToggleLabel: "EN",
    home: {
      title: "कैंपस में मदद चाहिए?",
      subtitle:
        "कुछ मिनटों में सुरक्षा या हॉस्टल की शिकायत दर्ज करें। अकाउंट की ज़रूरत नहीं, आप नाम गुप्त रख सकते हैं।",
      fileCta: "शिकायत दर्ज करें",
      fileHint: "आसान स्टेप-बाय-स्टेप फ़ॉर्म। अंग्रेज़ी, हिन्दी या हिंग्लिश में लिखें।",
      trackCta: "शिकायत स्थिति देखें",
      trackHint: "अपनी आईडी और ट्रैकिंग कोड से किसी भी फ़ोन पर स्थिति देखें।",
      myComplaintsCta: "मेरी शिकायतें",
      myComplaintsHint: "इस ब्राउज़र से दर्ज की गई शिकायतें देखें।",
      emergencyHeading: "आपातकालीन नंबर (कॉल करने के लिए टैप करें)",
      emergencyNote:
        "ऑनलाइन शिकायत से तुरंत सुरक्षा टीम नहीं पहुँचती। कोई ख़तरे में हो तो पहले कॉल करें।",
      privacyNote:
        "आपकी शिकायतें पूरी तरह निजी हैं। यहाँ कोई पब्लिक चार्ट या छात्र जानकारी नहीं दिखती।",
    },
    track: {
      title: "शिकायत स्थिति देखें",
      subtitle: "किसी भी फ़ोन से स्थिति जानने के लिए शिकायत आईडी और निजी ट्रैकिंग कोड डालें।",
      complaintIdLabel: "शिकायत आईडी",
      complaintIdPlaceholder: "उदा. CIR-2026-000001",
      trackingCodeLabel: "ट्रैकिंग कोड",
      trackingCodePlaceholder: "उदा. ABCD-EFGH-JKLM",
      checkButton: "स्थिति देखें",
      checkingButton: "जाँच हो रही है...",
      notFoundTitle: "शिकायत नहीं मिली",
      notFoundBody:
        "अपनी स्लिप से शिकायत आईडी और ट्रैकिंग कोड दोनों दोबारा जाँचें। पुरानी हटाई गई शिकायत यहाँ नहीं दिखती।",
      invalidInput: "कृपया सही शिकायत आईडी और पूरा ट्रैकिंग कोड डालें।",
      timelineTitle: "स्थिति समयरेखा",
      stepSubmitted: "दर्ज की गई",
      stepReview: "समीक्षा में",
      stepResolved: "हल हो गई",
      stepSpam: "अमान्य मानकर बंद",
      category: "श्रेणी",
      location: "कैंपस स्थान",
      submittedAt: "दर्ज समय",
      updatedAt: "अंतिम अपडेट",
      resolvedAt: "हल होने का समय",
      latestNote: "नया अपडेट",
      helplinesTitle: "24x7 सहायता हेल्पलाइन",
      privacyFootnote:
        "आपकी सुरक्षा के लिए यहाँ आपका नाम, फ़ोन नंबर या शिकायत का विवरण नहीं दिखाया जाता।",
    },
    confirmation: {
      savedHeading: "शिकायत दर्ज हो गई",
      complaintIdLabel: "शिकायत आईडी",
      trackingCodeLabel: "ट्रैकिंग कोड (केवल एक बार)",
      trackingOnceWarning:
        "यह ट्रैकिंग कोड अभी सुरक्षित कर लें। यह कहीं पढ़ा नहीं जा सकता और यह पेज बंद करने के बाद दोबारा नहीं दिखेगा।",
      copyBoth: "आईडी और कोड कॉपी करें",
      copied: "कॉपी हो गया",
      shareWhatsApp: "WhatsApp पर भेजें",
      downloadSlip: "स्लिप डाउनलोड करें",
      slipDownloaded: "रसीद स्लिप डाउनलोड हो गई।",
      trackLink: "स्थिति देखें",
      viewMyComplaint: "मेरी शिकायतें",
      fileAnother: "नई शिकायत दर्ज करें",
      iccNoticeTitle: "गोपनीय ICC समीक्षा",
      iccNoticeBody:
        "यौन उत्पीड़न की शिकायतें हमेशा आंतरिक शिकायत समिति (ICC) की गोपनीय मानवीय समीक्षा के लिए जाती हैं। महिला हेल्पलाइन 181 पर भी कॉल करें।",
      raggingNoticeTitle: "गोपनीय एंटी-रैगिंग समीक्षा",
      raggingNoticeBody:
        "रैगिंग की शिकायतें सीधे मानवीय समीक्षा में जाती हैं। आप 24x7 यूजीसी एंटी-रैगिंग हेल्पलाइन 1800-180-5522 पर भी कॉल कर सकते हैं।",
      helplinesTitle: "24x7 हेल्पलाइन (कॉल करें)",
      suggestedActions: "सुझाए गए अगले कदम",
    },
    dpdp: {
      notice:
        "गोपनीयता (DPDP): आपकी दी गई जानकारी केवल शिकायत हल करने के लिए उपयोग होगी। फ़ोटो लगाने पर केवल छोटा लिखित सारांश सेव होता है।",
      consentLabel: "मैं समझता/समझती हूँ कि मेरी शिकायत की जानकारी कैसे सुरक्षित और जाँची जाएगी।",
      consentError: "जमा करने से पहले कृपया गोपनीयता सहमति बॉक्स पर टिक करें।",
    },
  },
};
