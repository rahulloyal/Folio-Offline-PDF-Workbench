<p align="center">
  <img src="pdf-tool-logo.svg" alt="Folio Offline PDF Workbench Logo" width="84" height="84" />
</p>

<h1 align="center">Folio - Offline PDF Workbench</h1>

<p align="center">
  <strong>40-Tool Offline PDF Workbench, Visual Workflow Studio, 3D Book Reader, PDF Reader &amp; Editor, Document Scanner, Library Folders, and Local Wi-Fi Sharing (Folio Drop) for Android, Windows, Linux, macOS, and Web.</strong>
</p>

<p align="center">
  Freeware &middot; On-Device PDF Processing &middot; Zero AI APIs &middot; Version 2.1.0 (Build 8)
</p>

<p align="center">
  Developed by <strong>Rahul Loyal Dalmas</strong> &middot; Powered by <strong>Shruhh Inc</strong> &middot; <a href="https://rahulloyal.github.io/Folio-Offline-PDF-Workbench/">Privacy Policy, Terms &amp; Support</a>
</p>

---

## Overview

Folio is a freeware, cross-platform Flutter &amp; Electron application for reading, editing, summarizing, searching, translating, scanning, automating, organizing, converting, sharing, and securing PDF documents locally on your device. Core PDF processing runs offline using deterministic NLP (`TextRank`, `TF-IDF`, `MMR`, `BM25`), binary PDF parsing, offline OCR, and OpenXML document builders without external AI APIs or cloud document uploads. Optional Email/Google Sign-In is available via Firebase Authentication (with permanent in-app account deletion and local offline usage always supported via **Continue offline for now**).

---

## Download (Release v2.1.0)

Install directly on Windows, Linux, macOS, or Android from [GitHub Releases](../../releases):

| Platform | File Name | Version | Architecture | Recommended For |
| --- | --- | --- | --- | --- |
| **Windows** | `Folio-Setup-v2.1.0-x64.exe` | `2.1.0` | Windows 64-bit (`x64`) | Windows 10 / 11 laptops and desktop PCs (NSIS Installer) |
| **macOS** | `Folio-v2.1.0-mac-arm64.dmg` / `Folio-v2.1.0-mac-x64.dmg` | `2.1.0` | Apple Silicon (`arm64`) & Intel (`x64`) | macOS laptops and desktop Macs (DMG / ZIP) |
| **Linux** | `Folio-v2.1.0-linux-x64.AppImage` / `Folio-v2.1.0-linux-x64.deb` | `2.1.0` | Linux 64-bit (`x64`) | Ubuntu, Debian, Fedora, Arch & all Linux desktops |
| **Android** | `Folio-v1.5.0-arm64.apk` | `1.5.0` | ARM64 (`arm64-v8a`) | Modern Android phones and tablets (Recommended) |

---

## What's New in v1.2.0

### Folio Drop — Local Wi-Fi File Sharing (Zero Cloud)
- **Send & Receive Any File**: Dedicated Send File and Receive File actions with always-visible **Available Networks** peer discovery and confirmation prompts.
- **Native Background Notifications & Campus Wi-Fi Reliability**: Instant Accept/Reject action notifications on Android, parallel peer polling, and fallback transfer resilience.

### Library Folders, Document Scanner & Home Screen Widget
- **Multi-Color Library Folders**: Organize PDFs locally inside custom color-coded folders (`Invoices & Tax`, `Legal Contracts`, `Study Notes`, `Recent`) with live A4 page previews.
- **Quick Document Scan & Android Widget**: One-tap camera or gallery scan-to-PDF workflow directly from the mobile FAB or Android Home Screen widget.

### PDF Reader & Editor + 3D Book Reader
- **In-Place PDF Editor**: Highlight/markup, insert text, draw freehand, add shapes, place signatures/images, undo/redo, and save directly inside the reader.
- **3D Book Reader with Mobile Rotate**: Tactile spiral-bound mobile reader with an explicit **Rotate** control to flip into a two-page landscape spread, plus a full hardcover spread on Laptop/Desktop.

### Optional Account Authentication & Security Alerts
- **Email & Google Sign-In (Optional)**: First-launch welcome and sign-in screen with **Continue offline for now**, **Forgot Password** in-app recovery, **Announcements & Broadcasts** toggle, and permanent account deletion inside Settings.

---

## Screenshots

### Mobile Showcase

<table>
  <tr>
    <td align="center"><strong>Home Workbench &amp; Scan FAB</strong></td>
    <td align="center"><strong>Folio Drop — Send &amp; Nearby Peers</strong></td>
    <td align="center"><strong>Sign In / Offline Access</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/02-home-mobile.png" alt="Folio Mobile Home Screen with Scan FAB" width="240" /></td>
    <td><img src="docs/screenshots/03-folio-drop-mobile.png" alt="Folio Drop Send File and Available Networks" width="240" /></td>
    <td><img src="docs/screenshots/01-auth-mobile.png" alt="Folio Sign In Screen with Google and Offline Mode" width="240" /></td>
  </tr>
  <tr>
    <td align="center"><strong>PDF Reader &amp; Editor</strong></td>
    <td align="center"><strong>3D Book Reader (with Rotate)</strong></td>
    <td align="center"><strong>Library Folders &amp; Previews</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/04-pdf-reader-editor-mobile.png" alt="Folio Mobile PDF Reader and Editor Toolbar" width="240" /></td>
    <td><img src="docs/screenshots/05-book-reader-mobile.png" alt="Folio Mobile Book Reader with Rotate Option" width="240" /></td>
    <td><img src="docs/screenshots/06-library-mobile.png" alt="Folio Mobile Library with Multi-Color Folders" width="240" /></td>
  </tr>
  <tr>
    <td align="center" colspan="3"><strong>Mobile Book Reader — Rotated Landscape Two-Page Spread</strong></td>
  </tr>
  <tr>
    <td align="center" colspan="3"><img src="docs/screenshots/05b-book-reader-mobile-rotated.png" alt="Folio Mobile Book Reader Rotated Landscape Spread" width="620" /></td>
  </tr>
</table>

### Laptop &amp; Desktop Showcase

<table>
  <tr>
    <td align="center"><strong>Desktop Workbench &amp; Left Rail</strong></td>
    <td align="center"><strong>Laptop 3D Book Reader Spread</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/07-desktop-home.png" alt="Folio Laptop and Desktop Home Workbench" width="420" /></td>
    <td><img src="docs/screenshots/08-book-reader-desktop.png" alt="Folio Desktop Two-Page Book Reader Spread" width="420" /></td>
  </tr>
  <tr>
    <td align="center"><strong>Desktop Library &amp; Color Folders</strong></td>
    <td align="center"><strong>Desktop Folio Drop Wi-Fi Share</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/09-library-desktop.png" alt="Folio Desktop Library Folders and Grid" width="420" /></td>
    <td><img src="docs/screenshots/10-folio-drop-desktop.png" alt="Folio Desktop Folio Drop Screen" width="420" /></td>
  </tr>
</table>

---

## Core Features (40 Offline Tools)

- **Offline PDF Intelligence (No AI API)**: PDF Summarizer (`TextRank + TF-IDF + MMR`), Ask in PDF (`BM25`), Translate PDF (40+ languages + offline OCR), and PDF to Markdown.
- **Organize & Optimize**: Merge PDF, Split PDF, Extract Pages, Reorder & Delete, Scan to PDF, Compress PDF, Repair PDF, Crop, Rotate, Page Numbers, and Invert Colors.
- **Convert To & From PDF**: Images, Word (`.docx`), Excel (`.xlsx`), PowerPoint (`.pptx`), HTML, Plain Text, and archival **PDF/A-2B**.
- **Read, Edit, Watermark & Security**: PDF Reader & Editor, 3D Book Reader, Add/Remove Watermark, Forms, Compare, Metadata, Remove Metadata, Sign, Redact, and Protect & Unlock.

---

## Privacy and Technical Stack

- **Framework**: Flutter (Dart) targeting Android, Web, Windows, Linux, and macOS Desktop (Electron wrapper) from a single codebase.
- **On-Device PDF Processing**: No external LLM/AI endpoints and zero cloud uploads of your PDF documents.
- **Optional Cloud Services**: Firebase Authentication, Cloud Messaging broadcasts toggle, and Firebase Analytics diagnostics (documented in our [Privacy Policy](https://rahulloyal.github.io/Folio-Offline-PDF-Workbench/privacy-policy.html)).
- **Responsive Design**: Mobile-first bottom navigation scaling cleanly to a desktop navigation rail above `840px`.

---

## Build From Source

```bash
# Install dependencies
flutter pub get

# Run static analyzer and automated tests
flutter analyze
flutter test

# Run on Web (Chrome)
flutter run -d chrome

# Build optimized release APKs (per-ABI)
flutter build apk --release --split-per-abi

# Build release Web bundle
flutter build web --release
```

---

## License and Attribution

- **Software Type**: Freeware (Free for users to download and use)
- **Developer**: Rahul Loyal Dalmas
- **Powered By**: Shruhh Inc
- **License**: See [LICENSE](LICENSE) for complete freeware terms.

<!-- GREENPULSE:START -->
### Project Pulse
- Active maintenance: regular commits, comprehensive test suite, and clear issue triage keep the 40‑tool suite stable across Android, Windows, and Web.  
- Reliability tip: bundle the OCR engine with deterministic locale data and use Node’s `worker_threads` to isolate heavy OCR tasks, preventing event‑loop blockage.  

Live Demo: https://rahulloyal.github.io/Folio-Offline-PDF-Workbench/

*Generated on 2027‑01‑02*
<!-- GREENPULSE:END -->
