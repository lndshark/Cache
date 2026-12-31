import fs from 'fs';
import path from 'path';
import mysql, { Pool as MariaPool, RowDataPacket } from 'mysql2/promise';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

export type SqlEngine = 'sqlite' | 'mariadb';

export interface MariaDbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl: boolean;
}

export interface SqlAdapter {
  engine: SqlEngine;
  initSchema(): Promise<void>;
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  close(): Promise<void>;
}

interface SqliteDbLike {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): { changes: number | bigint };
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Record<string, unknown>[];
  };
  close(): void;
}

function resolveSqlitePath(): string {
  const envPath = (process.env.SQLITE_PATH || '').trim();
  const target = envPath ? path.resolve(envPath) : path.resolve(process.cwd(), 'data', 'foliovault.sqlite');
  const dir = path.dirname(target);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return target;
}

export function getEnvMariaDbConfig(): MariaDbConfig | null {
  const host = (process.env.MARIADB_HOST || '').trim();
  const user = (process.env.MARIADB_USER || '').trim();
  const database = (process.env.MARIADB_DATABASE || '').trim();
  if (!host || !user || !database) return null;
  const portRaw = Number(process.env.MARIADB_PORT || 3306);
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 3306;
  return {
    host,
    port,
    user,
    password: process.env.MARIADB_PASSWORD || '',
    database,
    ssl: String(process.env.MARIADB_SSL || '').toLowerCase() === 'true',
  };
}

class SqliteAdapter implements SqlAdapter {
  readonly engine: SqlEngine = 'sqlite';
  private db: SqliteDbLike;
  readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (loc: string) => SqliteDbLike };
    this.db = new DatabaseSync(filePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  async initSchema(): Promise<void> {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS families (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        uid TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        family_id TEXT NOT NULL,
        role TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        backup_schedule TEXT NOT NULL DEFAULT 'daily',
        last_backup_at TEXT NOT NULL DEFAULT '',
        encryption_enabled INTEGER NOT NULL DEFAULT 1,
        default_view TEXT NOT NULL DEFAULT 'grid',
        preferred_providers_json TEXT NOT NULL DEFAULT '[]',
        enabled_collections_json TEXT NOT NULL DEFAULT '["books","movies","comics","cards","music","games"]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_uid TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_uid) REFERENCES users(uid) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        collection_type TEXT NOT NULL,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        creator TEXT NOT NULL DEFAULT '',
        publisher TEXT NOT NULL DEFAULT '',
        release_year INTEGER NOT NULL DEFAULT 0,
        barcode TEXT NOT NULL DEFAULT '',
        format TEXT NOT NULL DEFAULT '',
        genre TEXT NOT NULL DEFAULT '',
        item_condition TEXT NOT NULL DEFAULT 'near_mint',
        status TEXT NOT NULL DEFAULT 'owned',
        location TEXT NOT NULL DEFAULT '',
        purchase_price REAL NOT NULL DEFAULT 0,
        current_value REAL NOT NULL DEFAULT 0,
        purchase_date TEXT NOT NULL DEFAULT '',
        rating REAL NOT NULL DEFAULT 0,
        cover_url TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        quantity INTEGER NOT NULL DEFAULT 1,
        tags_json TEXT NOT NULL DEFAULT '[]',
        custom_fields_json TEXT NOT NULL DEFAULT '{}',
        loaned_to TEXT NOT NULL DEFAULT '',
        loan_date TEXT NOT NULL DEFAULT '',
        loan_due_date TEXT NOT NULL DEFAULT '',
        metadata_source TEXT NOT NULL DEFAULT 'Manual Entry',
        encrypted_private_notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_items_family ON items(family_id);

      CREATE TABLE IF NOT EXISTS custom_field_defs (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        collection_type TEXT NOT NULL,
        label TEXT NOT NULL,
        field_key TEXT NOT NULL,
        field_type TEXT NOT NULL,
        options_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS loans (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        item_title TEXT NOT NULL,
        collection_type TEXT NOT NULL,
        borrower_name TEXT NOT NULL,
        borrower_contact TEXT NOT NULL DEFAULT '',
        loan_date TEXT NOT NULL,
        due_date TEXT NOT NULL DEFAULT '',
        returned_date TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
        FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_loans_family ON loans(family_id);

      CREATE TABLE IF NOT EXISTS sales (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        sale_type TEXT NOT NULL DEFAULT 'single',
        lot_title TEXT NOT NULL,
        sale_price REAL NOT NULL DEFAULT 0,
        fees REAL NOT NULL DEFAULT 0,
        shipping_cost REAL NOT NULL DEFAULT 0,
        net_proceeds REAL NOT NULL DEFAULT 0,
        total_cost_basis REAL NOT NULL DEFAULT 0,
        profit REAL NOT NULL DEFAULT 0,
        sale_date TEXT NOT NULL,
        buyer TEXT NOT NULL DEFAULT '',
        platform TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        items_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_sales_family ON sales(family_id, sale_date);

      CREATE TABLE IF NOT EXISTS item_valuation_history (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        value REAL NOT NULL,
        source TEXT NOT NULL DEFAULT 'Manual Edit',
        recorded_at TEXT NOT NULL,
        FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
        FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_val_hist_item ON item_valuation_history(family_id, item_id, recorded_at);

      CREATE TABLE IF NOT EXISTS app_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS card_checklists (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        series_url TEXT NOT NULL DEFAULT '',
        publisher TEXT NOT NULL DEFAULT '',
        sport TEXT NOT NULL DEFAULT '',
        release_year INTEGER NOT NULL DEFAULT 0,
        total_cards INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_checklists_family ON card_checklists(family_id);

      CREATE TABLE IF NOT EXISTS card_checklist_entries (
        id TEXT PRIMARY KEY,
        checklist_id TEXT NOT NULL,
        family_id TEXT NOT NULL,
        card_number TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        player TEXT NOT NULL DEFAULT '',
        team TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        tcdb_url TEXT NOT NULL DEFAULT '',
        front_image_url TEXT NOT NULL DEFAULT '',
        back_image_url TEXT NOT NULL DEFAULT '',
        estimated_value REAL NOT NULL DEFAULT 0,
        owned INTEGER NOT NULL DEFAULT 0,
        item_id TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (checklist_id) REFERENCES card_checklists(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_checklist_entries_list ON card_checklist_entries(checklist_id, sort_order);
    `);

    // Idempotent column migration for existing SQLite databases
    const userCols = this.db.prepare('PRAGMA table_info(users)').all() as Array<{ name?: string }>;
    if (!userCols.some((c) => c.name === 'enabled_collections_json')) {
      this.db.exec(
        `ALTER TABLE users ADD COLUMN enabled_collections_json TEXT NOT NULL DEFAULT '["books","movies","comics","cards","music","games"]'`
      );
    }

    // One-time migration: add "cards" module to existing user profiles so the new module appears immediately
    const migRow = this.db
      .prepare('SELECT setting_value FROM app_settings WHERE setting_key = ?')
      .get('migration:cards_enabled_v1') as { setting_value?: string } | undefined;
    if (!migRow) {
      const users = this.db.prepare('SELECT uid, enabled_collections_json FROM users').all() as Array<{
        uid: string;
        enabled_collections_json: string;
      }>;
      const updateStmt = this.db.prepare('UPDATE users SET enabled_collections_json = ? WHERE uid = ?');
      for (const u of users) {
        try {
          const parsed = JSON.parse(String(u.enabled_collections_json || '[]'));
          if (Array.isArray(parsed) && !parsed.includes('cards')) {
            updateStmt.run(JSON.stringify([...parsed, 'cards']), u.uid);
          }
        } catch {
          updateStmt.run(JSON.stringify(['books', 'movies', 'comics', 'cards', 'music', 'games']), u.uid);
        }
      }
      this.db
        .prepare('INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)')
        .run('migration:cards_enabled_v1', '1', new Date().toISOString());
    }
  }

  async all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    return stmt.all(...normalizeParams(params)) as T[];
  }

  async get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...normalizeParams(params));
    return (row as T) ?? null;
  }

  async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const stmt = this.db.prepare(sql);
    const res = stmt.run(...normalizeParams(params));
    return { changes: Number(res.changes || 0) };
  }

  async close(): Promise<void> {
    try {
      this.db.close();
    } catch {
      // ignore close errors
    }
  }
}

class MariaDbAdapter implements SqlAdapter {
  readonly engine: SqlEngine = 'mariadb';
  private pool: MariaPool;
  readonly hostSummary: string;

  constructor(config: MariaDbConfig) {
    this.hostSummary = `${config.host}:${config.port}/${config.database}`;
    this.pool = mysql.createPool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database,
      waitForConnections: true,
      connectionLimit: 6,
      queueLimit: 20,
      connectTimeout: 7000,
      ssl: config.ssl ? { rejectUnauthorized: true } : undefined,
      charset: 'utf8mb4',
    });
  }

  async testConnection(): Promise<void> {
    const conn = await this.pool.getConnection();
    try {
      await conn.ping();
    } finally {
      conn.release();
    }
  }

  async initSchema(): Promise<void> {
    await this.testConnection();
    const statements = [
      `CREATE TABLE IF NOT EXISTS families (
        id VARCHAR(128) PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        owner_id VARCHAR(128) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS users (
        uid VARCHAR(128) PRIMARY KEY,
        username VARCHAR(80) NOT NULL UNIQUE,
        email VARCHAR(200) NOT NULL UNIQUE,
        display_name VARCHAR(120) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        family_id VARCHAR(128) NOT NULL,
        role VARCHAR(24) NOT NULL,
        currency VARCHAR(12) NOT NULL DEFAULT 'USD',
        backup_schedule VARCHAR(24) NOT NULL DEFAULT 'daily',
        last_backup_at VARCHAR(40) NOT NULL DEFAULT '',
        encryption_enabled TINYINT(1) NOT NULL DEFAULT 1,
        default_view VARCHAR(24) NOT NULL DEFAULT 'grid',
        preferred_providers_json TEXT NOT NULL,
        enabled_collections_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_users_family (family_id),
        CONSTRAINT fk_users_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token_hash VARCHAR(128) PRIMARY KEY,
        user_uid VARCHAR(128) NOT NULL,
        expires_at VARCHAR(40) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_sessions_user (user_uid),
        CONSTRAINT fk_sessions_user FOREIGN KEY (user_uid) REFERENCES users(uid) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS items (
        id VARCHAR(128) PRIMARY KEY,
        family_id VARCHAR(128) NOT NULL,
        owner_id VARCHAR(128) NOT NULL,
        collection_type VARCHAR(24) NOT NULL,
        title VARCHAR(240) NOT NULL,
        subtitle VARCHAR(240) NOT NULL DEFAULT '',
        creator VARCHAR(200) NOT NULL DEFAULT '',
        publisher VARCHAR(160) NOT NULL DEFAULT '',
        release_year INT NOT NULL DEFAULT 0,
        barcode VARCHAR(64) NOT NULL DEFAULT '',
        format VARCHAR(80) NOT NULL DEFAULT '',
        genre VARCHAR(100) NOT NULL DEFAULT '',
        item_condition VARCHAR(32) NOT NULL DEFAULT 'near_mint',
        status VARCHAR(32) NOT NULL DEFAULT 'owned',
        location VARCHAR(120) NOT NULL DEFAULT '',
        purchase_price DECIMAL(14,2) NOT NULL DEFAULT 0,
        current_value DECIMAL(14,2) NOT NULL DEFAULT 0,
        purchase_date VARCHAR(32) NOT NULL DEFAULT '',
        rating DECIMAL(3,1) NOT NULL DEFAULT 0,
        cover_url VARCHAR(600) NOT NULL DEFAULT '',
        notes TEXT NOT NULL,
        quantity INT NOT NULL DEFAULT 1,
        tags_json TEXT NOT NULL,
        custom_fields_json TEXT NOT NULL,
        loaned_to VARCHAR(120) NOT NULL DEFAULT '',
        loan_date VARCHAR(32) NOT NULL DEFAULT '',
        loan_due_date VARCHAR(32) NOT NULL DEFAULT '',
        metadata_source VARCHAR(80) NOT NULL DEFAULT 'Manual Entry',
        encrypted_private_notes MEDIUMTEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_items_family (family_id),
        CONSTRAINT fk_items_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS custom_field_defs (
        id VARCHAR(128) PRIMARY KEY,
        family_id VARCHAR(128) NOT NULL,
        owner_id VARCHAR(128) NOT NULL,
        collection_type VARCHAR(24) NOT NULL,
        label VARCHAR(80) NOT NULL,
        field_key VARCHAR(64) NOT NULL,
        field_type VARCHAR(24) NOT NULL,
        options_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_cfd_family (family_id),
        CONSTRAINT fk_cfd_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS loans (
        id VARCHAR(128) PRIMARY KEY,
        family_id VARCHAR(128) NOT NULL,
        owner_id VARCHAR(128) NOT NULL,
        item_id VARCHAR(128) NOT NULL,
        item_title VARCHAR(240) NOT NULL,
        collection_type VARCHAR(24) NOT NULL,
        borrower_name VARCHAR(120) NOT NULL,
        borrower_contact VARCHAR(160) NOT NULL DEFAULT '',
        loan_date VARCHAR(32) NOT NULL,
        due_date VARCHAR(32) NOT NULL DEFAULT '',
        returned_date VARCHAR(32) NOT NULL DEFAULT '',
        status VARCHAR(24) NOT NULL,
        notes TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_loans_family (family_id),
        CONSTRAINT fk_loans_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
        CONSTRAINT fk_loans_item FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS sales (
        id VARCHAR(128) PRIMARY KEY,
        family_id VARCHAR(128) NOT NULL,
        owner_id VARCHAR(128) NOT NULL,
        sale_type VARCHAR(16) NOT NULL DEFAULT 'single',
        lot_title VARCHAR(240) NOT NULL,
        sale_price DECIMAL(14,2) NOT NULL DEFAULT 0,
        fees DECIMAL(14,2) NOT NULL DEFAULT 0,
        shipping_cost DECIMAL(14,2) NOT NULL DEFAULT 0,
        net_proceeds DECIMAL(14,2) NOT NULL DEFAULT 0,
        total_cost_basis DECIMAL(14,2) NOT NULL DEFAULT 0,
        profit DECIMAL(14,2) NOT NULL DEFAULT 0,
        sale_date VARCHAR(32) NOT NULL,
        buyer VARCHAR(120) NOT NULL DEFAULT '',
        platform VARCHAR(80) NOT NULL DEFAULT '',
        notes TEXT NOT NULL,
        items_json MEDIUMTEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_sales_family (family_id, sale_date),
        CONSTRAINT fk_sales_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS item_valuation_history (
        id VARCHAR(128) PRIMARY KEY,
        family_id VARCHAR(128) NOT NULL,
        item_id VARCHAR(128) NOT NULL,
        value DECIMAL(14,2) NOT NULL,
        source VARCHAR(80) NOT NULL DEFAULT 'Manual Edit',
        recorded_at VARCHAR(40) NOT NULL,
        INDEX idx_val_hist_item (family_id, item_id, recorded_at),
        CONSTRAINT fk_val_hist_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
        CONSTRAINT fk_val_hist_item FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS app_settings (
        setting_key VARCHAR(128) PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS card_checklists (
        id VARCHAR(128) PRIMARY KEY,
        family_id VARCHAR(128) NOT NULL,
        owner_id VARCHAR(128) NOT NULL,
        title VARCHAR(240) NOT NULL,
        series_url VARCHAR(580) NOT NULL DEFAULT '',
        publisher VARCHAR(160) NOT NULL DEFAULT '',
        sport VARCHAR(100) NOT NULL DEFAULT '',
        release_year INT NOT NULL DEFAULT 0,
        total_cards INT NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_checklists_family (family_id),
        CONSTRAINT fk_checklists_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS card_checklist_entries (
        id VARCHAR(128) PRIMARY KEY,
        checklist_id VARCHAR(128) NOT NULL,
        family_id VARCHAR(128) NOT NULL,
        card_number VARCHAR(64) NOT NULL DEFAULT '',
        title VARCHAR(240) NOT NULL,
        player VARCHAR(200) NOT NULL DEFAULT '',
        team VARCHAR(160) NOT NULL DEFAULT '',
        notes VARCHAR(500) NOT NULL DEFAULT '',
        tcdb_url VARCHAR(580) NOT NULL DEFAULT '',
        front_image_url VARCHAR(580) NOT NULL DEFAULT '',
        back_image_url VARCHAR(580) NOT NULL DEFAULT '',
        estimated_value DECIMAL(14,2) NOT NULL DEFAULT 0,
        owned TINYINT(1) NOT NULL DEFAULT 0,
        item_id VARCHAR(128) NOT NULL DEFAULT '',
        sort_order INT NOT NULL DEFAULT 0,
        INDEX idx_checklist_entries_list (checklist_id, sort_order),
        CONSTRAINT fk_checklist_entries_list FOREIGN KEY (checklist_id) REFERENCES card_checklists(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ];

    for (const stmt of statements) {
      await this.pool.query(stmt);
    }

    // Idempotent column migration for existing MariaDB/MySQL databases
    const [colRows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'enabled_collections_json'`
    );
    if (!colRows || colRows.length === 0) {
      await this.pool.query(
        `ALTER TABLE users ADD COLUMN enabled_collections_json TEXT NOT NULL`
      );
      await this.pool.query(
        `UPDATE users SET enabled_collections_json = ?`,
        [JSON.stringify(['books', 'movies', 'comics', 'cards', 'music', 'games'])]
      );
    }

    // One-time migration to enable cards for existing MariaDB users
    const [migRows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT setting_value FROM app_settings WHERE setting_key = ?`,
      ['migration:cards_enabled_v1']
    );
    if (!migRows || migRows.length === 0) {
      const [users] = await this.pool.execute<RowDataPacket[]>(
        'SELECT uid, enabled_collections_json FROM users'
      );
      for (const u of users) {
        try {
          const parsed = JSON.parse(String(u.enabled_collections_json || '[]'));
          if (Array.isArray(parsed) && !parsed.includes('cards')) {
            await this.pool.execute(
              'UPDATE users SET enabled_collections_json = ? WHERE uid = ?',
              [JSON.stringify([...parsed, 'cards']), String(u.uid)]
            );
          }
        } catch {
          await this.pool.execute(
            'UPDATE users SET enabled_collections_json = ? WHERE uid = ?',
            [JSON.stringify(['books', 'movies', 'comics', 'cards', 'music', 'games']), String(u.uid)]
          );
        }
      }
      await this.pool.execute(
        'INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)',
        ['migration:cards_enabled_v1', '1', new Date().toISOString()]
      );
    }
  }

  async all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(sql, normalizeParams(params));
    return rows as unknown as T[];
  }

  async get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const rows = await this.all<T>(sql, params);
    return rows[0] ?? null;
  }

  async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const [res] = await this.pool.execute(sql, normalizeParams(params));
    const affected = (res as { affectedRows?: number })?.affectedRows ?? 0;
    return { changes: Number(affected) };
  }

  async close(): Promise<void> {
    try {
      await this.pool.end();
    } catch {
      // ignore close errors
    }
  }
}

function normalizeParams(params: unknown[]): (string | number | null)[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (typeof p === 'number') return Number.isFinite(p) ? p : 0;
    return String(p);
  });
}

class StorageManager {
  private activeAdapter: SqlAdapter | null = null;
  private activeEngine: SqlEngine = 'sqlite';
  private mariaConfig: MariaDbConfig | null = getEnvMariaDbConfig();
  private initPromise: Promise<SqlAdapter> | null = null;
  private sqlitePath: string = resolveSqlitePath();

  async getAdapter(): Promise<SqlAdapter> {
    if (this.activeAdapter) return this.activeAdapter;
    if (!this.initPromise) {
      this.initPromise = this.bootstrapDefault().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  private async bootstrapDefault(): Promise<SqlAdapter> {
    const adapter = new SqliteAdapter(this.sqlitePath);
    await adapter.initSchema();
    this.activeAdapter = adapter;
    this.activeEngine = 'sqlite';
    return adapter;
  }

  getStatus() {
    const envMaria = getEnvMariaDbConfig();
    return {
      activeEngine: this.activeEngine,
      sqlitePath: this.sqlitePath,
      mariadbEnvConfigured: Boolean(envMaria),
      mariadbConfigured: Boolean(this.mariaConfig),
      mariadbTarget: this.mariaConfig
        ? `${this.mariaConfig.host}:${this.mariaConfig.port}/${this.mariaConfig.database}`
        : null,
    };
  }

  async testMariaDb(config: MariaDbConfig): Promise<void> {
    const temp = new MariaDbAdapter(config);
    try {
      await temp.testConnection();
    } finally {
      await temp.close();
    }
  }

  async switchToSqlite(): Promise<void> {
    const next = new SqliteAdapter(this.sqlitePath);
    await next.initSchema();
    const prev = this.activeAdapter;
    this.activeAdapter = next;
    this.activeEngine = 'sqlite';
    this.initPromise = Promise.resolve(next);
    if (prev && prev !== next) {
      await prev.close();
    }
  }

  async switchToMariaDb(overrideConfig?: MariaDbConfig): Promise<void> {
    const target = overrideConfig ?? this.mariaConfig ?? getEnvMariaDbConfig();
    if (!target) {
      throw new Error('MariaDB connection details are not configured.');
    }
    const next = new MariaDbAdapter(target);
    try {
      await next.initSchema();
    } catch (err) {
      await next.close();
      throw err;
    }
    const prev = this.activeAdapter;
    this.activeAdapter = next;
    this.activeEngine = 'mariadb';
    this.mariaConfig = target;
    this.initPromise = Promise.resolve(next);
    if (prev && prev !== next) {
      await prev.close();
    }
  }
}

export const storageManager = new StorageManager();
