// Dropdown options for the database InstanceForm.

export const syncStrategyOptions = [
  { value: '0', label: 'Manual (no auto-sync)' },
  { value: '5', label: 'Every 5 minutes' },
  { value: '15', label: 'Every 15 minutes' },
  { value: '30', label: 'Every 30 minutes' },
  { value: '60', label: 'Every hour' },
  { value: '360', label: 'Every 6 hours' },
  { value: '720', label: 'Every 12 hours' },
  { value: '1440', label: 'Every 24 hours' },
];

export const autoPullOptions = [
  { value: 'true', label: 'Enabled' },
  { value: 'false', label: 'Disabled' },
];

export const localOpsOptions = [
  { value: 'false', label: 'Disabled' },
  { value: 'true', label: 'Enabled' },
];

export const conflictStrategyOptions = [
  { value: 'override', label: 'Override (default)' },
  { value: 'align', label: 'Align' },
  { value: 'ask', label: 'Ask every time' },
];
