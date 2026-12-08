import { assertEquals } from '@std/assert';
import { isMediaManagementNestedPage } from '#shared/navigation/mediaManagement.ts';

const SECTIONS = ['naming', 'media-settings', 'quality-definitions'] as const;
const ARR_APPS = ['radarr', 'sonarr', 'lidarr'] as const;

Deno.test('isMediaManagementNestedPage: edit pages are nested for every Arr app and section', () => {
  for (const section of SECTIONS) {
    for (const arr of ARR_APPS) {
      const path = `/media-management/1/${section}/${arr}/Default`;
      assertEquals(isMediaManagementNestedPage(path), true, path);
    }
  }
});

Deno.test('isMediaManagementNestedPage: Lidarr edit pages get the Back button (YAN-3099)', () => {
  assertEquals(isMediaManagementNestedPage('/media-management/2/naming/lidarr/Music%20Naming'), true);
  assertEquals(isMediaManagementNestedPage('/media-management/2/media-settings/lidarr/Default'), true);
  assertEquals(isMediaManagementNestedPage('/media-management/2/quality-definitions/lidarr/Default'), true);
});

Deno.test('isMediaManagementNestedPage: new pages are nested', () => {
  for (const section of SECTIONS) {
    assertEquals(isMediaManagementNestedPage(`/media-management/1/${section}/new`), true, section);
  }
});

Deno.test('isMediaManagementNestedPage: section list pages are not nested', () => {
  for (const section of SECTIONS) {
    assertEquals(isMediaManagementNestedPage(`/media-management/1/${section}`), false, section);
    assertEquals(isMediaManagementNestedPage(`/media-management/1/${section}/`), false, section);
  }
  assertEquals(isMediaManagementNestedPage('/media-management/1'), false);
  assertEquals(isMediaManagementNestedPage('/media-management'), false);
});

Deno.test('isMediaManagementNestedPage: names containing arr or "new" text do not trigger nesting', () => {
  assertEquals(isMediaManagementNestedPage('/media-management/1/naming/views'), false);
  assertEquals(isMediaManagementNestedPage('/media-management/1/naming/newest'), false);
  assertEquals(isMediaManagementNestedPage('/media-management/1/naming/lidarr-ish'), false);
});

Deno.test('isMediaManagementNestedPage: tolerates an app base path prefix', () => {
  assertEquals(isMediaManagementNestedPage('/praxrr/media-management/1/naming/lidarr/Default'), true);
  assertEquals(isMediaManagementNestedPage('/praxrr/media-management/1/naming'), false);
});

Deno.test('isMediaManagementNestedPage: non media-management paths are not nested', () => {
  assertEquals(isMediaManagementNestedPage('/quality-profiles/1/radarr/new'), false);
});
