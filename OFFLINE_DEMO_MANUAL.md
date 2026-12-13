# CodeRoom — Offline Switch & Demo Manual

A step-by-step guide for running **CodeRoom** offline over an Ethernet switch with **macOS** and **Windows** student laptops.

---

## 1. Hardware & Cabling

1. Power on your **Ethernet switch**.
2. Connect your **Linux server** to any switch port using a **UTP (RJ45)** cable.
3. Connect each **student laptop (Mac / Windows)** to the switch using **UTP (RJ45)** cables *(MacBooks without an RJ45 port need a USB-C to Ethernet adapter)*.
4. On student laptops, **turn off Wi-Fi** so traffic routes only through the switch.

---

## 2. First-Time Preparation (While Still Online)

Run once while you still have internet so all required Docker images (`mysql:8.4`, `gcc:13`, `python:3.12-alpine`, `eclipse-temurin:21-jdk`) are cached locally:

```bash
./coderoom setup
```

*(Optional)* Seed ready-made demo accounts:

```bash
php scripts/seed_demo_accounts.php
```

This creates `admin@`, `prof@` and `student1@` to `student3@wmsu.edu.ph` with random passwords, saved in `.demo-credentials.json` on this computer (never committed).

Verify offline readiness anytime:

```bash
./coderoom check
```

---

## 3. Starting the Server for Demo / Class

### Option A: Standalone Switch (No Router / No DHCP)
1. Find your Ethernet interface name (e.g. `enp0s20f0u1`, `enp3s0`, `eth0`):
   ```bash
   ip -o link show
   ```
2. Start the server + built-in DHCP (`dnsmasq`) in one command:
   ```bash
   ./coderoom start --switch <ETH_IFACE>
   ```
   - Automatically starts Docker, `coderoom-mysql`, and the 8-worker PHP server on `0.0.0.0:8000`.
   - Assigns `192.168.10.1/24` to `<ETH_IFACE>`, opens port `8000` in `ufw`/`firewalld`, and hands out `192.168.10.50`–`192.168.10.150` to student laptops.
   - **Student URL:** `http://192.168.10.1:8000`

### Option B: Switch Connected to a Router / Existing DHCP
```bash
./coderoom start
```
Students open the LAN IP URL printed in the terminal (e.g. `http://<SERVER_LAN_IP>:8000`).

---

## 4. Pre-Demo Verification

1. On the server, check health:
   ```bash
   ./coderoom status
   ```
   Or open `http://127.0.0.1:8000/api/health` and confirm `"ok": true` and `"ready": true`.
2. On one **Mac or Windows** laptop, open Chrome, Edge, or Safari and go to `http://192.168.10.1:8000` (ignore any *"No Internet"* warning on the Ethernet icon).

---

## 5. Live Demo Flow

1. **Professor (`prof@wmsu.edu.ph`):**
   - Create a room and copy the **Join Code**.
   - Create a challenge (Python, C++, or Java) with sample and hidden test cases.
2. **Student (Mac / Windows laptop):**
   - Sign up with an `@wmsu.edu.ph` email (in `OFFLINE_MODE=true`, the 6-digit OTP appears directly on screen—no internet required) or log in.
   - Join the room using the **Join Code**.
   - Write and submit a solution (optionally demonstrate copy/paste blocking and tab-switch tracking).
3. **Professor Review:**
   - Open **Submissions** to view the auto-graded score, per-test-case results, and anti-cheating activity counts.

---

**Forgot a password during class?** Offline there is no email: an administrator sets a new one under Users. Students are not locked out for longer than 5 minutes after wrong guesses.

## 6. Shutdown

- Press **`Ctrl+C`** in the terminal running `./coderoom start` (cleanly stops the web server, `dnsmasq`, and restores NetworkManager state).
- Optionally stop the MySQL container:
  ```bash
  ./coderoom stop
  ```

---

## 7. Quick Troubleshooting

- **Student laptop cannot open `http://192.168.10.1:8000` ("Can't be reached"):**
  1. **Check the URL protocol:** Always type `http://192.168.10.1:8000` (NOT `https://`). Browsers like Chrome or Edge may auto-redirect to HTTPS and fail.
  2. **Turn OFF Wi-Fi** on the student laptop so all traffic is forced through the Ethernet cable.
  3. **Check physical link:** Verify the RJ45 link LED lights up on both the switch port and the laptop port/dongle.
  4. **Verify IP address assigned to student laptop:**
     - **Windows (`ipconfig` in cmd):** Check Ethernet adapter.
       - If it shows `169.254.x.x` (or no IP), run `ipconfig /renew` or unplug and replug the cable.
       - Alternatively, set a **Manual / Static IP**:
         - IP Address: `192.168.10.55`
         - Subnet Mask: `255.255.255.0`
         - Default Gateway: `192.168.10.1`
     - **macOS (System Settings → Network → Ethernet):**
       - Check IPv4 address. If self-assigned (`169.254.x.x`), change Configure IPv4 to **Manually**:
         - IP Address: `192.168.10.55`
         - Subnet Mask: `255.255.255.0`
         - Router: `192.168.10.1`
  5. **Ping test from student laptop:**
     ```bash
     ping 192.168.10.1
     ```
  6. **Server Firewall:** Ensure UDP port `67` (DHCP) and TCP port `8000` (Web) are allowed in UFW / firewalld on the server (handled automatically by `./coderoom start --switch <iface>`).
- **OTP takes 5 seconds or fails:**
  - Confirm `OFFLINE_MODE=true` is in `.env` and run `./coderoom check`.
- **Auto-grader fails:**
  - Run `./coderoom check` and verify `gcc:13`, `python:3.12-alpine`, and `eclipse-temurin:21-jdk` are all `[OK]`.
