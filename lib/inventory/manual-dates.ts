import type {BoardBooking} from './board';
import {validDate,addDays} from './gantt';
/** Do not remove explicit maintenance/blocked reservations; only transit padding is overridable. */
export function manualDateRange(b:BoardBooking){
 if(b.status==='blocked')return {from:b.from,to:b.to};
 const dates=[b.start,b.end,...(b.deliveryRequired!==false?[b.delivery||(validDate(b.start)?addDays(b.start,-1):'')]:[]),...(b.pickupRequired!==false?[b.pickup||(validDate(b.end)?addDays(b.end,1):'')]:[])].filter(validDate).sort();
 const from=dates[0]||b.from,to=dates.at(-1)||b.to;
 return b.unitSegment?{from:[from,b.from].sort().at(-1)!,to:[to,b.to].sort()[0]}:{from,to};
}
