Subject: Dev54 native launch experience — integration package and acceptance checklist

Hi Dev54 Team,

Our goal is simple: your customer enters their website URL, selects their app branding, and receives a mobile app that feels intentional from launch—not a website with an unfamiliar loading screen.

Petal remains your native compiler and delivery service. You retain customers, the website/app editor, assets, licences, billing and customer credential vault. Customers do not need their own Codemagic account or a second native wrapper.

The attached package consolidates the current build API, native capabilities, purchases and restoration, preview purchase testing, and reviewed Apple/Google subscription setup. It also includes optional prompts for customers' website builders and a small website adapter. These extend the existing injected bridge; they do not introduce another SDK, identity system or billing engine.

Please use the following customer journey:
1. Enter URL and app name; confirm icon and launch background.
2. Check mobile readiness and show only the relevant website improvements.
3. Request a watermarked Android preview, display queue/progress and safe error reasons, then provide the APK once it is ready.
4. Offer optional website prompts for features such as biometric session unlock, OAuth and subscriptions. Wrapping alone must not be presented as automatically adding a working account system.
5. For store delivery, guide customers through their own Apple/Google accounts and app-specific setup. Show subscription changes and exact prices for approval before applying them.
6. Rebuild whenever native configuration or SDKs change, and complete the acceptance checklist before advertising a feature as verified.

Please confirm which of these screens you already have, how your existing website bridge maps to Petal's injected runtime, and which app we should use for joint device acceptance. There should be one native bridge owner and one store-purchase engine, not duplicate implementations.

Important boundaries: API publication and runner activation are separate from source implementation. The new purchases and store-provisioning features still need customer-configured device/store acceptance. RevenueCat catalog mapping is not yet automated, TestFlight tester invitations remain a customer-store step, and launch-screen dismissal timing needs device verification. The guide distinguishes these from capabilities already implemented.

Best,
Petal / Custard AI
