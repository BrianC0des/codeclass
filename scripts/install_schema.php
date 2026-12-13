<?php
/**
 * Clean install: loads db/schema.sql into the configured database, which must be empty.
 * Uses PDO because the schema's trigger bodies (BEGIN ... END) cannot be split by the mysql client's
 * default ";" delimiter. Never drops anything. Run: php scripts/install_schema.php
 */
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/db.php';

$pdo = db();
$tables = (int)$pdo->query('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn();
if ($tables > 0) {
    fwrite(STDERR, "[FAIL] The database already has $tables table(s). Clean install only runs on an empty database; use scripts/migrate_phase13_academic_model.php to upgrade.\n");
    exit(1);
}
$pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, true); // the server only accepts multi-statement text this way
$st = $pdo->query((string)file_get_contents(dirname(__DIR__) . '/db/schema.sql'));
while ($st->nextRowset()) { /* surface errors from every statement */ }
echo "[OK] Schema version 13 installed.\n";
