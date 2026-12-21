import { describe, expect, it } from 'vitest';
import { openDatabase } from '../electron/main/db';
import { LATEST_SCHEMA, runMigrations } from '../electron/main/migrations';
import { pgSchemaSql } from '../electron/main/ppk/pg';

describe('migrasi 17 (indeks)', () => {
  it('menambah indeks dari skema 16 tanpa mengubah data, dan ikut di skema server', () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    db.pragma('user_version = 16');
    db.exec('DROP TABLE document_signoffs; DROP TABLE signature_specimens; DROP TABLE signature_bank; DROP TABLE ppk_spt; DROP TABLE ppk_verif_batches'); // v18–v21, v24 dijalankan ulang
    for (const c of ['deleted_at', 'deleted_by', 'delete_reason']) db.exec(`ALTER TABLE ppk_invitations DROP COLUMN ${c}`); // v23 dijalankan ulang
    for (const c of ['max_ap_usd', 'max_ap_idr', 'bhp', 'fx_estimate']) db.exec(`ALTER TABLE ppk_contract_year_values DROP COLUMN ${c}`);
    for (const i of ['idx_audit_entity', 'idx_ppk_agenda_asg_user', 'idx_ppk_tasks_assignee', 'idx_ppk_contracts_program', 'idx_ppk_bl_account']) db.exec(`DROP INDEX ${i}`);
    db.prepare("INSERT INTO audit_log (id, at, actor_name, action, entity, entity_id) VALUES ('a1','t','x','ppk.agenda.create','ppk_agendas','g1')").run();
    expect(runMigrations(db)).toBe(LATEST_SCHEMA);
    const plan = db.prepare("EXPLAIN QUERY PLAN SELECT * FROM audit_log WHERE entity = 'ppk_agendas' AND entity_id = 'g1'").all() as Array<{ detail: string }>;
    expect(plan.map((p) => p.detail).join()).toContain('idx_audit_entity');
    expect((db.prepare('SELECT count(*) n FROM audit_log').get() as { n: number }).n).toBe(1);
    expect(pgSchemaSql()).toContain('CREATE INDEX idx_audit_entity ON audit_log(entity, entity_id)');
  });
});
