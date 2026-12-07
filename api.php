<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');

$rootDir = __DIR__;
$dataDir = $rootDir . '/data';
$postDir = $rootDir . '/post';
$siteJsonPath = $rootDir . '/site-data.json';
$siteJsPath = $rootDir . '/site-data.js';
$subsPath = $dataDir . '/subscribers.json';
$authPath = $dataDir . '/admin-auth.json';

if (!is_dir($dataDir)) {
    @mkdir($dataDir, 0755, true);
}
if (!is_dir($postDir)) {
    @mkdir($postDir, 0755, true);
}

// Ensure data/.htaccess exists to block direct public access to subscribers/auth files
$dataHtaccess = $dataDir . '/.htaccess';
if (!file_exists($dataHtaccess)) {
    @file_put_contents($dataHtaccess, "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
}

if (session_status() === PHP_SESSION_NONE) {
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['SERVER_PORT'] ?? '') === '443');
    session_set_cookie_params([
        'lifetime' => 86400,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => $isHttps,
    ]);
    session_start();
}

function respond(array $payload, int $status = 200): void {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function readJsonInput(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function getAuthData(string $authPath): array {
    if (file_exists($authPath)) {
        $raw = @file_get_contents($authPath);
        $data = json_decode((string)$raw, true);
        if (is_array($data) && !empty($data['username']) && !empty($data['passwordHash'])) {
            return $data;
        }
    }
    $default = [
        'username' => 'admin',
        'passwordHash' => password_hash('JobAlert@2026', PASSWORD_DEFAULT),
    ];
    @file_put_contents($authPath, json_encode($default, JSON_PRETTY_PRINT), LOCK_EX);
    return $default;
}

function isAdminLoggedIn(): bool {
    return !empty($_SESSION['jobalert_admin']) && $_SESSION['jobalert_admin'] === true;
}

function requireAdmin(): void {
    if (!isAdminLoggedIn()) {
        respond(['ok' => false, 'error' => 'Unauthorized. Please login again.'], 401);
    }
}

function sanitizeSlug(string $slug): string {
    $s = strtolower(trim($slug));
    $s = preg_replace('/[^a-z0-9-]+/', '-', $s);
    $s = trim((string)$s, '-');
    return $s !== '' ? $s : 'post';
}

function saveCatalog(array $siteData, string $siteJsonPath, string $siteJsPath): void {
    $siteData['updatedAt'] = (int)round(microtime(true) * 1000);
    $json = json_encode($siteData, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        respond(['ok' => false, 'error' => 'Failed to encode site data JSON.'], 500);
    }
    if (@file_put_contents($siteJsonPath, $json, LOCK_EX) === false) {
        respond(['ok' => false, 'error' => 'Cannot write site-data.json. Check folder permissions on Hostinger.'], 500);
    }
    $js = "// Auto-generated catalog for Job Alert (job-alert.info)\nwindow.JOBALERT_DEFAULT_DATA = " . $json . ";\n";
    @file_put_contents($siteJsPath, $js, LOCK_EX);
}

$action = (string)($_GET['action'] ?? '');

if ($action === 'ping') {
    respond([
        'ok' => true,
        'backend' => 'hostinger-php',
        'loggedIn' => isAdminLoggedIn(),
    ]);
}

if ($action === 'data') {
    if (!file_exists($siteJsonPath)) {
        respond(['ok' => false, 'error' => 'site-data.json not found'], 404);
    }
    $raw = @file_get_contents($siteJsonPath);
    $data = json_decode((string)$raw, true);
    if (!is_array($data)) {
        respond(['ok' => false, 'error' => 'Invalid site-data.json'], 500);
    }
    respond(['ok' => true, 'data' => $data]);
}

if ($action === 'subscribe' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $input = readJsonInput();
    $email = strtolower(trim((string)($input['email'] ?? '')));
    $page = trim((string)($input['page'] ?? '/'));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        respond(['ok' => false, 'error' => 'Please enter a valid Gmail ID.'], 400);
    }

    $subs = [];
    if (file_exists($subsPath)) {
        $decoded = json_decode((string)@file_get_contents($subsPath), true);
        if (is_array($decoded)) $subs = $decoded;
    }

    $nowFormatted = date('d M Y, h:i A');
    $foundIdx = -1;
    foreach ($subs as $i => $row) {
        if (strtolower((string)($row['email'] ?? '')) === $email) {
            $foundIdx = $i;
            break;
        }
    }

    $entry = [
        'id' => $foundIdx !== -1 ? ($subs[$foundIdx]['id'] ?? ('sub-' . time())) : ('sub-' . (int)round(microtime(true) * 1000)),
        'email' => $email,
        'page' => substr($page !== '' ? $page : '/', 0, 200),
        'date' => $nowFormatted,
    ];

    if ($foundIdx !== -1) {
        $subs[$foundIdx] = $entry;
    } else {
        array_unshift($subs, $entry);
    }

    if (@file_put_contents($subsPath, json_encode($subs, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX) === false) {
        respond(['ok' => false, 'error' => 'Could not save subscriber.'], 500);
    }
    respond(['ok' => true, 'subscriber' => $entry]);
}

if ($action === 'login' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $input = readJsonInput();
    $user = trim((string)($input['username'] ?? ''));
    $pass = (string)($input['password'] ?? '');
    $auth = getAuthData($authPath);

    if ($user === $auth['username'] && password_verify($pass, $auth['passwordHash'])) {
        session_regenerate_id(true);
        $_SESSION['jobalert_admin'] = true;
        respond(['ok' => true, 'username' => $auth['username']]);
    }
    respond(['ok' => false, 'error' => 'Invalid Username or Password.'], 401);
}

if ($action === 'logout') {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], (bool)$params['secure'], (bool)$params['httponly']);
    }
    session_destroy();
    respond(['ok' => true]);
}

if ($action === 'change_password' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    requireAdmin();
    $input = readJsonInput();
    $curr = (string)($input['currentPassword'] ?? '');
    $newUser = trim((string)($input['newUsername'] ?? ''));
    $newPass = (string)($input['newPassword'] ?? '');

    $auth = getAuthData($authPath);
    if (!password_verify($curr, $auth['passwordHash'])) {
        respond(['ok' => false, 'error' => 'Current password galat hai.'], 400);
    }
    if ($newUser === '' || strlen($newPass) < 5) {
        respond(['ok' => false, 'error' => 'Username required hai aur password kam se kam 5 characters ka ho.'], 400);
    }

    $updated = [
        'username' => $newUser,
        'passwordHash' => password_hash($newPass, PASSWORD_DEFAULT),
    ];
    @file_put_contents($authPath, json_encode($updated, JSON_PRETTY_PRINT), LOCK_EX);
    respond(['ok' => true]);
}

if ($action === 'save_post' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    requireAdmin();
    $input = readJsonInput();
    $siteData = $input['siteData'] ?? null;
    $slug = sanitizeSlug((string)($input['slug'] ?? ''));
    $postHtml = (string)($input['postHtml'] ?? '');

    if (!is_array($siteData) || !isset($siteData['categories'])) {
        respond(['ok' => false, 'error' => 'Invalid siteData payload.'], 400);
    }

    if ($postHtml !== '' && $slug !== '') {
        $postHtml = preg_replace('/<script\b(?![^>]*type=["\']application\/ld\+json["\'])[^>]*>.*?<\/script>/is', '', $postHtml);
        // Re-inject exit-popup.js cleanly at the end if stripped by script sanitizer
        if (strpos($postHtml, 'exit-popup.js') === false) {
            $postHtml = str_replace('</body>', "  <script src=\"/exit-popup.js?v=5\"></script>\n</body>", $postHtml);
        }
        $targetFile = $postDir . '/' . $slug . '.html';
        if (@file_put_contents($targetFile, $postHtml, LOCK_EX) === false) {
            respond(['ok' => false, 'error' => 'Failed to write post HTML file.'], 500);
        }
    }

    saveCatalog($siteData, $siteJsonPath, $siteJsPath);
    respond(['ok' => true, 'updatedAt' => $siteData['updatedAt'] ?? time(), 'slug' => $slug]);
}

if ($action === 'delete_post' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    requireAdmin();
    $input = readJsonInput();
    $siteData = $input['siteData'] ?? null;
    $slug = sanitizeSlug((string)($input['slug'] ?? ''));
    $deleteFile = !empty($input['deleteFile']);

    if (!is_array($siteData) || !isset($siteData['categories'])) {
        respond(['ok' => false, 'error' => 'Invalid siteData payload.'], 400);
    }

    if ($deleteFile && $slug !== '') {
        $targetFile = $postDir . '/' . $slug . '.html';
        if (file_exists($targetFile)) {
            @unlink($targetFile);
        }
    }

    saveCatalog($siteData, $siteJsonPath, $siteJsPath);
    respond(['ok' => true, 'updatedAt' => $siteData['updatedAt'] ?? time()]);
}

if ($action === 'save_catalog' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    requireAdmin();
    $input = readJsonInput();
    $siteData = $input['siteData'] ?? null;
    if (!is_array($siteData) || !isset($siteData['categories'])) {
        respond(['ok' => false, 'error' => 'Invalid siteData payload.'], 400);
    }
    saveCatalog($siteData, $siteJsonPath, $siteJsPath);
    respond(['ok' => true, 'updatedAt' => $siteData['updatedAt'] ?? time()]);
}

if ($action === 'subscribers') {
    requireAdmin();
    $subs = [];
    if (file_exists($subsPath)) {
        $decoded = json_decode((string)@file_get_contents($subsPath), true);
        if (is_array($decoded)) $subs = $decoded;
    }
    respond(['ok' => true, 'subscribers' => $subs]);
}

if ($action === 'delete_subscriber' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    requireAdmin();
    $input = readJsonInput();
    $id = (string)($input['id'] ?? '');
    $subs = [];
    if (file_exists($subsPath)) {
        $decoded = json_decode((string)@file_get_contents($subsPath), true);
        if (is_array($decoded)) $subs = $decoded;
    }
    $subs = array_values(array_filter($subs, function ($item) use ($id) {
        return (string)($item['id'] ?? '') !== $id;
    }));
    @file_put_contents($subsPath, json_encode($subs, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
    respond(['ok' => true, 'subscribers' => $subs]);
}

if ($action === 'clear_subscribers' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    requireAdmin();
    @file_put_contents($subsPath, '[]', LOCK_EX);
    respond(['ok' => true]);
}

respond(['ok' => false, 'error' => 'Unknown action.'], 400);
