import type { Entity } from '@/types';
import { getTransformsForEntity } from '@/services/transforms/registry';
import { TOOL_CATALOG } from '@/services/tools/catalog';

/** What can be run on an entity: built-in transforms and external tools that accept its type. */
export const runnableFor = (entity: Entity) => ({
  transforms: getTransformsForEntity(entity.type),
  tools: TOOL_CATALOG.filter((t) => t.input.entityTypes.includes(entity.type)),
});
