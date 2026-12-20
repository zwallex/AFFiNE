import * as contextMenu from '@blocksuite/affine-components/context-menu';
import { signal } from '@preact/signals-core';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import zod from 'zod';

import { typeConfig } from '../core/common/property-menu.js';
import { t } from '../core/logical/type-presets.js';
import { propertyType } from '../core/property/property-config.js';
import { createFromBaseCellRenderer } from '../core/property/renderer.js';
import type { Property } from '../core/view-manager/property.js';
import {
  CheckboxCell,
  checkboxPropertyConfig,
} from '../property-presets/checkbox/cell-renderer.js';

type LinkedPropertyData = { target: string };

const linkedSettings: contextMenu.MenuConfig = () => undefined;

const linkedModelConfig = (type: string, name: string) =>
  propertyType(type).modelConfig<LinkedPropertyData, boolean, boolean>({
    name,
    propertyData: {
      schema: zod.object({ target: zod.string() }),
      default: () => ({ target: '' }),
    },
    jsonValue: {
      schema: zod.boolean(),
      isEmpty: () => false,
      type: () => t.boolean.instance(),
    },
    rawValue: {
      schema: zod.boolean(),
      default: () => false,
      fromString: () => ({ value: false }),
      toString: ({ value }) => String(value),
      toJson: ({ value }) => value,
      fromJson: ({ value }) => value,
    },
  });

const linkedPropertyConfig = linkedModelConfig(
  'linked',
  'Linked'
).createPropertyMeta({
  cellRenderer: { view: createFromBaseCellRenderer(CheckboxCell) },
  menuItems: property => {
    expectTypeOf(property.data$.value).toEqualTypeOf<
      Partial<LinkedPropertyData>
    >();
    return [linkedSettings];
  },
});

// Has a settings hook, but nothing to offer right now (e.g. read-only).
const noSettingsPropertyConfig = linkedModelConfig(
  'no-settings',
  'No settings'
).createPropertyMeta({
  cellRenderer: { view: createFromBaseCellRenderer(CheckboxCell) },
  menuItems: () => [],
});

const metas = [
  checkboxPropertyConfig,
  linkedPropertyConfig,
  noSettingsPropertyConfig,
];
const metaOf = (type: string) => metas.find(meta => meta.type === type);

const createProperty = (type: string) => {
  const type$ = signal(type);
  const data$ = signal<Record<string, unknown>>(
    metaOf(type)?.config.propertyData.default() ?? {}
  );
  return {
    type$,
    data$,
    typeCanSet: true,
    // Like the data sources: a new type starts from its default data.
    typeSet: vi.fn((next: string) => {
      type$.value = next;
      data$.value = metaOf(next)?.config.propertyData.default() ?? {};
    }),
    meta$: {
      get value() {
        return metaOf(type$.value);
      },
    },
    view: { propertyMetas$: signal(metas) },
  };
};

const renderTypeMenu = (property: ReturnType<typeof createProperty>) => {
  const actionSpy = vi.spyOn(contextMenu.menu, 'action');
  const dynamicSpy = vi.spyOn(contextMenu.menu, 'dynamic');
  typeConfig(property as unknown as Property);
  const selectType = (name: string) => {
    const action = actionSpy.mock.calls.find(
      ([config]) => config.name === name
    )?.[0];
    if (!action) throw new Error(`No type named ${name} in the menu`);
    return action.select(document.createElement('div'));
  };
  const settings = () => {
    const items = dynamicSpy.mock.calls[0]?.[0];
    expect(dynamicSpy).toHaveBeenCalledTimes(1);
    if (!items) throw new Error('No type-specific settings slot in the menu');
    return items();
  };
  return { selectType, settings };
};

describe('property type menu', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the settings of the current type below the type', () => {
    const property = createProperty('linked');
    const { settings } = renderTypeMenu(property);

    expect(settings()).toEqual([linkedSettings]);
  });

  it('shows no settings for a type without menu items', () => {
    const property = createProperty('checkbox');
    const { settings } = renderTypeMenu(property);

    expect(settings()).toEqual([]);
  });

  it('keeps the menu open after switching to a type with settings', () => {
    const property = createProperty('checkbox');
    const { selectType, settings } = renderTypeMenu(property);

    expect(selectType('Linked')).toBe(false);
    expect(property.typeSet).toHaveBeenCalledWith('linked');
    expect(settings()).toEqual([linkedSettings]);
  });

  it('closes the menu after switching to a type without settings', () => {
    const property = createProperty('linked');
    const { selectType } = renderTypeMenu(property);

    expect(selectType('Checkbox')).toBeUndefined();
    expect(property.typeSet).toHaveBeenCalledWith('checkbox');
  });

  it('closes the menu after switching to a type whose hook has no settings', () => {
    const property = createProperty('checkbox');
    const { selectType, settings } = renderTypeMenu(property);

    expect(selectType('No settings')).toBeUndefined();
    expect(property.typeSet).toHaveBeenCalledWith('no-settings');
    expect(settings()).toEqual([]);
  });

  it('does nothing when the current type is selected again', () => {
    const property = createProperty('linked');
    const { selectType } = renderTypeMenu(property);

    expect(selectType('Linked')).toBeUndefined();
    expect(property.typeSet).not.toHaveBeenCalled();
  });
});
