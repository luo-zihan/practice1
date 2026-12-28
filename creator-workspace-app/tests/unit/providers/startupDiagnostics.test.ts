import { describe, expect, it } from 'vitest';
import type { DatabaseInitResult } from '@/database';
import { getStartupDiagnostics } from '@/providers/startup/startupDiagnostics';

describe('getStartupDiagnostics', () => {
  it('reports a safe shape for a READY startup with a healthy database', () => {
    const databaseInitResult: DatabaseInitResult = {
      state: 'READY',
      health: {
        status: 'healthy',
        schemaVersion: 1,
        databaseFormatVersion: 1,
        migrationVersion: '0000_initial_metadata',
      },
      compatibility: { kind: 'COMPATIBLE_CURRENT' },
    };

    const diagnostics = getStartupDiagnostics({
      status: 'READY',
      databaseInitResult,
      applicationComposed: true,
    });

    expect(diagnostics).toEqual({
      status: 'READY',
      databaseHealth: 'healthy',
      databaseCompatibility: 'COMPATIBLE_CURRENT',
      schemaVersion: 1,
      databaseFormatVersion: 1,
      applicationComposed: true,
    });
  });

  it('reports null infra fields before any database result exists', () => {
    const diagnostics = getStartupDiagnostics({
      status: 'UNINITIALIZED',
      databaseInitResult: null,
      applicationComposed: false,
    });

    expect(diagnostics).toEqual({
      status: 'UNINITIALIZED',
      databaseHealth: null,
      databaseCompatibility: null,
      schemaVersion: null,
      databaseFormatVersion: null,
      applicationComposed: false,
    });
  });

  it('only contains infrastructure-level keys — no raw rows, business content, or secret-shaped keys', () => {
    const diagnostics = getStartupDiagnostics({
      status: 'BLOCKED',
      databaseInitResult: null,
      applicationComposed: false,
    });

    expect(Object.keys(diagnostics).sort()).toEqual(
      [
        'applicationComposed',
        'databaseCompatibility',
        'databaseHealth',
        'databaseFormatVersion',
        'schemaVersion',
        'status',
      ].sort(),
    );
  });
});
