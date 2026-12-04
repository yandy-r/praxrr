type QualityProfileState = Record<number, Record<string, boolean>>;

interface ProfileDatabase {
  id: number;
  qualityProfiles: { name: string }[];
}

export function filterQualityProfileState(databases: ProfileDatabase[], state: QualityProfileState) {
  const namesByDatabase = new Map(
    databases.map(({ id, qualityProfiles }) => [id, new Set(qualityProfiles.map(({ name }) => name))])
  );
  const available: QualityProfileState = {};
  let hasUnavailableSelections = false;

  for (const [databaseId, profiles] of Object.entries(state)) {
    const id = Number(databaseId);
    const availableNames = namesByDatabase.get(id);
    const entries = Object.entries(profiles).filter(([name, selected]) => {
      if (availableNames?.has(name)) return true;
      if (selected) hasUnavailableSelections = true;
      return false;
    });
    if (entries.length > 0) available[id] = Object.fromEntries(entries);
  }

  return { available, hasUnavailableSelections };
}
