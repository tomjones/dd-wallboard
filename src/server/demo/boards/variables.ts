import type { TemplateVariable } from '../../../shared/model';
import { REGIONS } from '../company';

export function envVariable(): TemplateVariable {
  return { name: 'env', prefix: 'env', defaults: ['prod'], availableValues: ['prod', 'staging'] };
}

export function regionVariable(): TemplateVariable {
  return {
    name: 'region',
    prefix: 'region',
    defaults: ['*'],
    availableValues: REGIONS.map((r) => r.id),
  };
}
