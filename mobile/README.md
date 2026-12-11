# SentinelGraph Mobile (React Native + Expo)

Customer-facing fraud complaint portal for **Susheva Bank**, styled with the exact **Unit21 Woblo** design system (`DM Sans`, `Space Mono`, `#e74a44` coral primary, `#009bbe` cyan accents, `#15be74` emerald verified states, and `#070707` dark executive header) from the SentinelGraph web app.

## Features

- **Home Portal**: Dark executive intake banner, 3-column top-accented KPI cards (`Filed`, `DETECT Linked`, `In Review`), 6 quick-report fraud category tiles, recent complaints preview, and 1930 NCRP helpline notice.
- **3-Step Complaint Wizard**:
  1. **Pick Transaction**: Search and tap any transaction directly from Susheva Bank's ledger (`GET /api/transactions`), or switch to Manual UTR/Reference mode.
  2. **Incident Details & SHA-256 Proof**: Select fraud category, add NCRP 1930 acknowledgement reference, describe the incident, and attach screenshots (`expo-image-picker`) or PDF receipts (`expo-document-picker`) directly into the backend's immutable SHA-256 Digital Evidence Vault (`POST /api/evidence/upload`).
  3. **Review & Official Receipt**: Commits a `Complaint` + `ComplaintTransactionLink` via `POST /api/complaints`, triggers live **DETECT Rule 1 (Complaint Convergence)** evaluation, writes a tamper-evident audit entry, and returns an official `CMP_...` receipt with a SHA-256 fingerprint.
- **Live Tracking (`My Complaints`)**: Filterable complaint list with a 4-stage visual progress timeline (`Submitted → Ledger & DETECT Link → AML Triage & Review → Investigation Case`).
- **Server & Identity (`Server`)**: Configure the backend URL (`localhost`, `10.0.2.2`, or your LAN IP for Expo Go) and test `/api/health`.

## Quick Start (Expo `58.0.5` / SDK 58)

> **Node Requirement:** Expo SDK 58 requires Node `>= 22.13` (or `>= 24.3`). If your default shell uses an older Node version via Volta/nvm, prefix commands with `PATH="/opt/homebrew/bin:$PATH"` (Homebrew Node 24) or switch your Node version.

1. Start the SentinelGraph FastAPI backend from the repo root:
   ```bash
   cd backend && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   ```
2. Start the Expo mobile app:
   ```bash
   cd mobile
   npm install
   npx expo start
   ```
3. Launch on your target device:
   - Press **`i`** for iOS Simulator (connects to `http://localhost:8000/api`)
   - Press **`a`** for Android Emulator (connects to `http://10.0.2.2:8000/api`)
   - Press **`w`** for Expo Web browser preview
   - Scan the QR code with **Expo Go** on a physical phone, then open the **Server** tab and set `http://<YOUR_MAC_LAN_IP>:8000/api`
