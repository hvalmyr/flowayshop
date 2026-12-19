import type { Knex } from '@medusajs/framework/mikro-orm/knex';
import { ContainerRegistrationKeys } from '@medusajs/framework/utils';
import type { MedusaContainer } from '@medusajs/framework/types';

export type Database = Knex;
export function flowayDb(container: MedusaContainer): Database {
  return container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
}
export async function rows<T>(db: Database, sql: string, bindings: (string|number|boolean|null)[] = []): Promise<T[]> {
  const result = await db.raw(sql, bindings);
  return result.rows as T[];
}

// Only Floway-owned tables; no writes to native Medusa tables.
// Serialized, transactional, explicitly versioned migration. Run before serving traffic.
export async function migrateFloway(db: Database) {
  await db.transaction(async trx => {
    await trx.raw("select pg_advisory_xact_lock(284271,1)");
    await trx.raw("create schema if not exists floway_core");
    await trx.raw("create table if not exists floway_core.schema_version (version integer primary key)");
    const versions = await rows<{version:number}>(trx,"select version from floway_core.schema_version order by version");
    if (versions.some((v,i)=>v.version!==i+1||v.version>8)) throw new Error('Unsupported Floway schema version');
    if (!versions.length) await trx.raw(`
      create table floway_core.account (
        id uuid primary key, email text not null unique, name text not null, phone text not null,
        consent_version text not null, verified_at timestamptz not null default now()
      );
      create table floway_core.magic_link (
        digest text primary key, email text not null, registration jsonb,
        expires_at timestamptz not null, consumed_at timestamptz
      );
      create index magic_link_expiry on floway_core.magic_link(expires_at);
      create table floway_core.session (
        digest text primary key, account_id uuid not null references floway_core.account(id),
        expires_at timestamptz not null, revoked_at timestamptz
      );
      create index session_account on floway_core.session(account_id);
      create table floway_core.rate_bucket (
        bucket text primary key, window_start timestamptz not null, count integer not null check(count>0)
      );
      create table floway_core.audit (
        id uuid primary key, actor text not null, action text not null, entity text not null,
        occurred_at timestamptz not null default now(), result text not null, change jsonb not null
      );
      create table floway_core.setting (
        key text primary key, value jsonb not null, version integer not null check(version>0)
      );
      create table floway_core.job (
        id uuid primary key, kind text not null, dedup_key text not null,
        payload jsonb not null, state text not null check(state in ('queued','running','done','dead')),
        attempts integer not null default 0 check(attempts>=0),
        max_attempts integer not null check(max_attempts between 1 and 10),
        available_at timestamptz not null default now(),
        lease_until timestamptz, fence uuid, last_error text,
        unique(kind,dedup_key)
      );
      create index job_ready on floway_core.job(state,available_at,lease_until);
      insert into floway_core.schema_version(version) values(1);
    `);
    if(versions.length<2)await trx.raw(`
      create table floway_core.staff_role (
        actor_id text primary key, role text not null check(role in ('owner','catalog_reader','settings_manager')),
        active boolean not null default true
      );
      insert into floway_core.schema_version(version) values(2);
    `);
    if(versions.length<3)await trx.raw(`
      create table floway_core.asset (
        id uuid primary key, owner text not null, digest text not null,
        state text not null check(state in ('staged','ready','failed')),
        original_key text not null, derivative_key text not null,
        created_at timestamptz not null default now(), unique(owner,digest)
      );
      create table floway_core.product_asset (
        product_id text not null, asset_id uuid not null references floway_core.asset(id),
        rank integer not null check(rank>=0), primary key(product_id,asset_id), unique(product_id,rank)
      );
      insert into floway_core.schema_version(version) values(3);
    `);
    if(versions.length<4)await trx.raw(`
      create table floway_core.catalog_boundary (
        id integer primary key check(id=1), version bigint not null default 0,
        active uuid references floway_core.audit(id)
      );
      insert into floway_core.catalog_boundary(id) values(1);
      create table floway_core.availability_probe (
        id uuid primary key, product_id text not null, catalog_version bigint not null,
        created_at timestamptz not null default now()
      );
      insert into floway_core.schema_version(version) values(4);
    `);
    if(versions.length<5)await trx.raw(`
      create table floway_core.customer_link (
        account_id uuid primary key references floway_core.account(id), customer_id text not null unique
      );
      insert into floway_core.schema_version(version) values(5);
    `);
    if(versions.length<6)await trx.raw(`
      create unique index catalog_request_once on floway_core.audit(actor,(change->>'requestKey')) where change->>'requestKey' is not null;
      insert into floway_core.schema_version(version) values(6);
    `);
    if(versions.length<7)await trx.raw(`
      create table floway_core.staff_magic_link (
        digest text primary key, actor_id text not null references floway_core.staff_role(actor_id),
        email text not null, expires_at timestamptz not null, consumed_at timestamptz
      );
      create index staff_magic_link_expiry on floway_core.staff_magic_link(expires_at);
      create table floway_core.staff_session (
        digest text primary key, actor_id text not null references floway_core.staff_role(actor_id),
        email text not null, auth_identity_id text not null, expires_at timestamptz not null, revoked_at timestamptz
      );
      create index staff_session_actor on floway_core.staff_session(actor_id);
      insert into floway_core.schema_version(version) values(7);
    `);
    if(versions.length<8)await trx.raw(`
      create table floway_core.bulk_draft (
        actor_id text primary key references floway_core.staff_role(actor_id),
        revision integer not null check(revision>=0),
        draft jsonb not null, updated_at timestamptz not null default now()
      );
      insert into floway_core.schema_version(version) values(8);
    `);
  });
}

