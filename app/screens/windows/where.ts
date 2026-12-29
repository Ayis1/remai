// Which page of the connectors and skills window is open, and what one brings to another.
import { create } from 'zustand';

export type Tab = 'yours' | 'browse' | 'make';
export const useWhere = create(() => ({ tab: 'yours' as Tab, browse: 'connectors' as 'connectors' | 'skills', make: 'connector' as 'connector' | 'skill', wish: '' }));
export const goTo = useWhere.setState;
