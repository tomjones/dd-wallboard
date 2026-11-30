import type { BoardWidget, TimeRange } from '../../shared/model';
import type { DatadogClient, DatadogRequest } from '../types';
import { EndpointError } from './errors';
import type { RawDefinition } from './raw';

/** Everything a resolver needs for one widget. */
export interface ResolveContext {
  widget: BoardWidget;
  /** The Datadog definition, template variables already substituted. */
  definition: RawDefinition;
  range: TimeRange;
  now: number;
  /** Calls Datadog and tags any failure with the endpoint, so errors can name a permission. */
  call<T>(request: Omit<DatadogRequest, 'signal'>): Promise<T>;
}

export function createCall(client: DatadogClient, signal?: AbortSignal): ResolveContext['call'] {
  return async <T>(request: Omit<DatadogRequest, 'signal'>): Promise<T> => {
    try {
      return await client.request<T>({ ...request, ...(signal ? { signal } : {}) });
    } catch (error) {
      throw new EndpointError(error, request.path);
    }
  };
}
