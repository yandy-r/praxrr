/**
 * SQL generation helpers for custom format condition type-specific data
 */

import type { ConditionData } from '#shared/pcd/display.ts';

/**
 * Escape a string for SQL
 */
export function esc(value: string): string {
  return value.replace(/'/g, "''");
}

/**
 * Generate SQL to insert a condition's type-specific data using name-based FKs
 */
export function generateConditionValueSql(
  formatName: string,
  conditionName: string,
  condition: ConditionData
): string[] {
  const sqls: string[] = [];

  switch (condition.type) {
    case 'release_title':
    case 'release_group':
    case 'edition':
      if (condition.patterns && condition.patterns.length > 0) {
        for (const pattern of condition.patterns) {
          sqls.push(
            `INSERT INTO condition_patterns (custom_format_name, condition_name, regular_expression_name) VALUES ('${esc(formatName)}', '${esc(conditionName)}', '${esc(pattern.name)}')`
          );
        }
      }
      break;

    case 'language':
      if (condition.languages && condition.languages.length > 0) {
        for (const lang of condition.languages) {
          sqls.push(
            `INSERT INTO condition_languages (custom_format_name, condition_name, language_name, except_language) VALUES ('${esc(formatName)}', '${esc(conditionName)}', '${esc(lang.name)}', ${lang.except ? 1 : 0})`
          );
        }
      }
      break;

    case 'source':
      if (condition.sources && condition.sources.length > 0) {
        for (const source of condition.sources) {
          sqls.push(
            `INSERT INTO condition_sources (custom_format_name, condition_name, source) VALUES ('${esc(formatName)}', '${esc(conditionName)}', '${esc(source)}')`
          );
        }
      }
      break;

    case 'resolution':
      if (condition.resolutions && condition.resolutions.length > 0) {
        for (const res of condition.resolutions) {
          sqls.push(
            `INSERT INTO condition_resolutions (custom_format_name, condition_name, resolution) VALUES ('${esc(formatName)}', '${esc(conditionName)}', '${esc(res)}')`
          );
        }
      }
      break;

    case 'quality_modifier':
      if (condition.qualityModifiers && condition.qualityModifiers.length > 0) {
        for (const qm of condition.qualityModifiers) {
          sqls.push(
            `INSERT INTO condition_quality_modifiers (custom_format_name, condition_name, quality_modifier) VALUES ('${esc(formatName)}', '${esc(conditionName)}', '${esc(qm)}')`
          );
        }
      }
      break;

    case 'release_type':
      if (condition.releaseTypes && condition.releaseTypes.length > 0) {
        for (const rt of condition.releaseTypes) {
          sqls.push(
            `INSERT INTO condition_release_types (custom_format_name, condition_name, release_type) VALUES ('${esc(formatName)}', '${esc(conditionName)}', '${esc(rt)}')`
          );
        }
      }
      break;

    case 'indexer_flag':
      if (condition.indexerFlags && condition.indexerFlags.length > 0) {
        for (const flag of condition.indexerFlags) {
          sqls.push(
            `INSERT INTO condition_indexer_flags (custom_format_name, condition_name, flag) VALUES ('${esc(formatName)}', '${esc(conditionName)}', '${esc(flag)}')`
          );
        }
      }
      break;

    case 'size':
      if (condition.size) {
        const minBytes = condition.size.minBytes ?? 'NULL';
        const maxBytes = condition.size.maxBytes ?? 'NULL';
        sqls.push(
          `INSERT INTO condition_sizes (custom_format_name, condition_name, min_bytes, max_bytes) VALUES ('${esc(formatName)}', '${esc(conditionName)}', ${minBytes}, ${maxBytes})`
        );
      }
      break;

    case 'year':
      if (condition.years) {
        const minYear = condition.years.minYear ?? 'NULL';
        const maxYear = condition.years.maxYear ?? 'NULL';
        sqls.push(
          `INSERT INTO condition_years (custom_format_name, condition_name, min_year, max_year) VALUES ('${esc(formatName)}', '${esc(conditionName)}', ${minYear}, ${maxYear})`
        );
      }
      break;
  }

  return sqls;
}

export function generateConditionValueDeleteSql(
  formatName: string,
  conditionName: string,
  condition: ConditionData
): string[] {
  const sqls: string[] = [];

  switch (condition.type) {
    case 'release_title':
    case 'release_group':
    case 'edition':
      if (condition.patterns && condition.patterns.length > 0) {
        for (const pattern of condition.patterns) {
          sqls.push(
            `DELETE FROM condition_patterns WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}' AND regular_expression_name = '${esc(pattern.name)}'`
          );
        }
      } else {
        sqls.push(
          `DELETE FROM condition_patterns WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}'`
        );
      }
      break;

    case 'language':
      if (condition.languages && condition.languages.length > 0) {
        for (const lang of condition.languages) {
          sqls.push(
            `DELETE FROM condition_languages WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}' AND language_name = '${esc(lang.name)}' AND except_language = ${lang.except ? 1 : 0}`
          );
        }
      } else {
        sqls.push(
          `DELETE FROM condition_languages WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}'`
        );
      }
      break;

    case 'source':
      if (condition.sources && condition.sources.length > 0) {
        for (const source of condition.sources) {
          sqls.push(
            `DELETE FROM condition_sources WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}' AND source = '${esc(source)}'`
          );
        }
      } else {
        sqls.push(
          `DELETE FROM condition_sources WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}'`
        );
      }
      break;

    case 'resolution':
      if (condition.resolutions && condition.resolutions.length > 0) {
        for (const res of condition.resolutions) {
          sqls.push(
            `DELETE FROM condition_resolutions WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}' AND resolution = '${esc(res)}'`
          );
        }
      } else {
        sqls.push(
          `DELETE FROM condition_resolutions WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}'`
        );
      }
      break;

    case 'quality_modifier':
      if (condition.qualityModifiers && condition.qualityModifiers.length > 0) {
        for (const qm of condition.qualityModifiers) {
          sqls.push(
            `DELETE FROM condition_quality_modifiers WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}' AND quality_modifier = '${esc(qm)}'`
          );
        }
      } else {
        sqls.push(
          `DELETE FROM condition_quality_modifiers WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}'`
        );
      }
      break;

    case 'release_type':
      if (condition.releaseTypes && condition.releaseTypes.length > 0) {
        for (const rt of condition.releaseTypes) {
          sqls.push(
            `DELETE FROM condition_release_types WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}' AND release_type = '${esc(rt)}'`
          );
        }
      } else {
        sqls.push(
          `DELETE FROM condition_release_types WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}'`
        );
      }
      break;

    case 'indexer_flag':
      if (condition.indexerFlags && condition.indexerFlags.length > 0) {
        for (const flag of condition.indexerFlags) {
          sqls.push(
            `DELETE FROM condition_indexer_flags WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}' AND flag = '${esc(flag)}'`
          );
        }
      } else {
        sqls.push(
          `DELETE FROM condition_indexer_flags WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}'`
        );
      }
      break;

    case 'size':
      if (condition.size) {
        const minBytes = condition.size.minBytes ?? 'NULL';
        const maxBytes = condition.size.maxBytes ?? 'NULL';
        sqls.push(
          `DELETE FROM condition_sizes WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}' AND min_bytes IS ${minBytes === 'NULL' ? 'NULL' : minBytes} AND max_bytes IS ${maxBytes === 'NULL' ? 'NULL' : maxBytes}`
        );
      } else {
        sqls.push(
          `DELETE FROM condition_sizes WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}'`
        );
      }
      break;

    case 'year':
      if (condition.years) {
        const minYear = condition.years.minYear ?? 'NULL';
        const maxYear = condition.years.maxYear ?? 'NULL';
        sqls.push(
          `DELETE FROM condition_years WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}' AND min_year IS ${minYear === 'NULL' ? 'NULL' : minYear} AND max_year IS ${maxYear === 'NULL' ? 'NULL' : maxYear}`
        );
      } else {
        sqls.push(
          `DELETE FROM condition_years WHERE custom_format_name = '${esc(formatName)}' AND condition_name = '${esc(conditionName)}'`
        );
      }
      break;
  }

  return sqls;
}
