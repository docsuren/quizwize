Quizwize – surveys, quizzes and exams, website version 1.0
A WizeLabs initiative of WizeLabs Health. (c) 2026 WizeLabs Health. All rights reserved.

Upload every file in this folder (including .nojekyll) to the top level of a GitHub repository named quizwize, then
Settings > Pages > Build and deployment > Source: Deploy from a branch > Branch: main, folder / (root) > Save.
The site opens at https://docsuren.github.io/quizwize/ within a few minutes. If you use another account or repository name, change "site" in config.json.

index.html               The application (works offline after the first visit). Forms stay in each user's browser; responses go
                         to each creator's own Google Sheet through Quizwize-connector.gs.
config.json              "site": address used in share links.  "api": the WizeLabs community forum script (community_google_script.txt).
                         "live": the live-quiz relay (Supabase project URL and anon public key). Empty values switch those features off.
Quizwize.apk             The Android app offered on the "Get the app" page.
Quizwize.html            Offline single-file version.
Quizwize-connector.gs    The Google Apps Script each creator pastes into their own Google Sheet (also copyable inside the app).
manifest.webmanifest, sw.js, icon-*.png, maskable-512.png, favicon-48.png, apple-touch-icon.png   Install and offline support.

Keep the Android signing key (quizwize-release.jks) and its password private. Never upload them to GitHub.
