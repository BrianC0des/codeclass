<?php
declare(strict_types=1);

/**
 * Sends a 6-digit OTP email via SMTP (if configured in .env).
 *
 * Returns true if delivered via live SMTP, false otherwise.
 */
function send_otp_email(string $toEmail, string $subject, string $otpCode, string $purposeLabel): bool
{
    $cfg = require __DIR__ . '/../config.php';
    $smtp = $cfg['smtp'] ?? [];

    // One-time codes are secrets: they are never written to a log.
    if (!empty($cfg['offline_mode'])) {
        return false;
    }

    $host = trim((string)($smtp['host'] ?? ''));
    $user = trim((string)($smtp['user'] ?? ''));
    $pass = (string)($smtp['pass'] ?? '');
    $port = (int)($smtp['port'] ?? 587);
    $from = trim((string)($smtp['from'] ?? 'noreply@wmsu.edu.ph'));

    if ($host === '' || $user === '' || $pass === '') {
        return false;
    }

    $body = "Hello,\r\n\r\n"
          . "Your CodeRoom 6-digit verification code for {$purposeLabel} is:\r\n\r\n"
          . "    {$otpCode}\r\n\r\n"
          . "This code expires in 10 minutes. If you did not request this, please ignore this email.\r\n\r\n"
          . "— WMSU CodeRoom Platform\r\n";

    return smtp_send_raw($host, $port, $user, $pass, $from, $toEmail, $subject, $body);
}

function smtp_send_raw(
    string $host,
    int $port,
    string $user,
    string $pass,
    string $from,
    string $to,
    string $subject,
    string $body
): bool {
    $remote = ($port === 465 ? 'ssl://' : '') . $host . ':' . $port;
    $fp = @stream_socket_client($remote, $errno, $errstr, 5);
    if (!$fp) {
        return false;
    }
    stream_set_timeout($fp, 5);

    $read = static function () use ($fp): string {
        $data = '';
        while ($line = fgets($fp, 515)) {
            $data .= $line;
            if (isset($line[3]) && $line[3] === ' ') {
                break;
            }
        }
        return $data;
    };

    $write = static function (string $cmd) use ($fp): void {
        fwrite($fp, $cmd . "\r\n");
    };

    $read();
    $write('EHLO coderoom.local');
    $read();

    if ($port === 587) {
        $write('STARTTLS');
        $resp = $read();
        if (str_starts_with($resp, '220')) {
            @stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT);
            $write('EHLO coderoom.local');
            $read();
        }
    }

    $write('AUTH LOGIN');
    $read();
    $write(base64_encode($user));
    $read();
    $write(base64_encode($pass));
    $authResp = $read();
    if (!str_starts_with($authResp, '235')) {
        fclose($fp);
        return false;
    }

    $write("MAIL FROM:<{$from}>");
    $read();
    $write("RCPT TO:<{$to}>");
    $read();
    $write('DATA');
    $read();

    $headers = [
        "From: CodeRoom <{$from}>",
        "To: <{$to}>",
        "Subject: {$subject}",
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Date: ' . date(DATE_RFC2822),
    ];
    $write(implode("\r\n", $headers) . "\r\n\r\n" . $body . "\r\n.");
    $sendResp = $read();
    $write('QUIT');
    fclose($fp);

    return str_starts_with($sendResp, '250');
}
