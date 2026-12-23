# Persistent development data

Status: Approved design

## Context

The root dev command clears DATABASE_URL and replaces the encryption key on every launch. That behavior is appropriate for a sample, but loses real work.

## Goals

Use the configured Neon database after verifying its Drizzle history. Allow a fresh checkout to start with private persistent PostgreSQL and stable keys without an account. Keep the sample explicitly disposable. Verify records after stopping and starting the processes.

## Non-goals

No transfer of existing memory sessions, cloud provisioning on startup, automatic remote migrations, new schema or changes to billing, permissions or execution policy.

## Scope and implementation boundary

The root scripts and packages/adapters/scripts development launcher own selection, preflight, local database lifecycle and loopback defaults. Reuse the trial socket transport for local development only. Leave production composition, repository methods, migrations and authentication unchanged. Keep Git workspaces and artifact bodies on persistent disk.
