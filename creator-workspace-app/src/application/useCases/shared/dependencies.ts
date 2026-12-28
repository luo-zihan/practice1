import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';

/** Injected into `create*()` use cases — forwarded to the domain factory, which defaults to `systemClock`/`defaultIdGenerator` when omitted. Production wiring (`createApplication.ts`) never needs to pass these explicitly; tests supply deterministic fakes — see ../../README.md "Clock / ID". */
export interface CreateUseCaseDependencies {
  readonly clock?: Clock;
  readonly idGenerator?: IdGenerator;
}

/** Injected into mutation (`rename*`/`archive*`/...) use cases — forwarded to the domain mutation, which defaults to `systemClock` when omitted. */
export interface MutateUseCaseDependencies {
  readonly clock?: Clock;
}
