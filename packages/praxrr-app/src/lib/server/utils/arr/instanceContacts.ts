import type { ArrInstance } from '$db/queries/arrInstances.ts';

type Target = Pick<ArrInstance, 'id' | 'type' | 'url'>;
const contacts = new Map<number, Map<string, string>>();

function targetKey({ type, url }: Target): string {
  return `${type}:${url}`;
}

export function observeSuccessfulContact(target: Target): () => void {
  let instanceContacts = contacts.get(target.id);
  if (!instanceContacts) {
    instanceContacts = new Map();
    contacts.set(target.id, instanceContacts);
  }
  const history = instanceContacts;
  const key = targetKey(target);
  return () => {
    history.set(key, new Date().toISOString());
  };
}

export function getLastSuccessfulContact(target: Target): string | null {
  return contacts.get(target.id)?.get(targetKey(target)) ?? null;
}

export function forgetInstanceContacts(instanceId: number): void {
  contacts.delete(instanceId);
}
