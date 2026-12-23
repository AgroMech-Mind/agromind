/** Números: cuánto se gasta, en qué máquina y cuánto rinde cada litro. */
import { useMemo, useState } from 'react';
import { download, historyCsv } from '../../lib/csv';
import { dateKey, spent, totals } from '../../lib/derive';
import { hours, liters, machineName, money, number } from '../../lib/format';
import type { Currency } from '../../lib/types';
import { useApp } from '../context';
import { Bars, Columns, type Mark } from '../parts/charts';
import { useCurrency } from '../parts/editor';
import { Button, Chip, Empty } from '../parts/kit';
import { go } from '../router';

const PERIODS = [['30 días', 30], ['90 días', 90], ['12 meses', 365], ['Todo', null]] as const;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** 1.250.000 → «1,3 M», 45.000 → «45 mil» */
const compact = (n: number): string => (n >= 1e6 ? `${number(n / 1e6)} M` : n >= 1e4 ? `${number(n / 1e3, 0)} mil` : number(n, 0));

export function NumbersScreen() {
  const { view, profile } = useApp(), usual = useCurrency();
  const [period, setPeriod] = useState(2), [chosen, setCurrency] = useState<Currency | null>(null);
  const days = PERIODS[period]![1], all = [...view.machines, ...view.archived];
  // Otro teléfono puede tener el reloj un poco adelantado.
  const to = Math.max(+view.now, Date.parse(view.events[0]?.occurred_at ?? '') || 0);
  const first = view.events.at(-1), from = days ? to - days * 864e5 : first ? Date.parse(first.occurred_at) - 1 : to;
  const rows = useMemo(() => totals(all, view.events, { from, to }).filter((r) => r.hours || r.liters || r.failures || r.maintenance || r.cost.USD || r.cost.ARS), [view, from, to]);
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
  const cost = { ARS: sum((r) => r.cost.ARS), USD: sum((r) => r.cost.USD) }, fuel = sum((r) => r.liters), worked = sum((r) => r.hours);
  const both = cost.ARS > 0 && cost.USD > 0, currency = chosen && cost[chosen] ? chosen : cost[usual] ? usual : cost.ARS ? 'ARS' : 'USD';

  const byMonth = useMemo(() => {
    if (days !== null && days < 60) return [];
    // Solo meses enteros (más el actual), y no más de doce: un mes cortado parecería barato.
    const map = new Map<string, number>(), out: Mark[] = [], end = new Date(to), begin = new Date(from);
    for (const e of view.events) if (spent(e) && e.currency === currency) { const k = dateKey(new Date(e.occurred_at)).slice(0, 7); map.set(k, (map.get(k) ?? 0) + spent(e)); }
    const first = new Date(begin.getFullYear(), begin.getMonth() + (days === null ? 0 : 1), 1), oldest = new Date(end.getFullYear(), end.getMonth() - 11, 1);
    for (const d = first > oldest ? first : oldest; +d <= to; d.setMonth(d.getMonth() + 1)) {
      const k = dateKey(d).slice(0, 7);
      out.push({ key: k, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, value: map.get(k) ?? 0 });
    }
    return out.length > 1 ? out : [];
  }, [view, currency, from, to, days]);
  const byMachine: Mark[] = rows.filter((r) => r.cost[currency] > 0).sort((a, b) => b.cost[currency] - a.cost[currency]).slice(0, 8).map((r) => ({ key: r.machine.id, label: machineName(r.machine), value: r.cost[currency] }));

  if (!view.events.some((e) => e.type !== 'registro')) return <><header className="head"><h1>Números</h1></header><Empty icon="chart" title="Los números salen solos"><p>A medida que anotes gasoil, horas y arreglos, acá ves cuánto cuesta y cuánto rinde cada máquina.</p><Button onClick={() => go('')}>Registrar algo</Button></Empty></>;

  const table = rows.sort((a, b) => b.cost[currency] - a.cost[currency] || b.hours - a.hours);
  return (
    <>
      <header className="head"><h1>Números</h1><Button kind="soft" icon="download" onClick={() => download(`agromind-${profile.org.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}-${dateKey(view.now)}.csv`, historyCsv(view))}>Excel</Button></header>
      <div className="chips scroll" role="group" aria-label="Período">{PERIODS.map(([name], i) => <Chip key={name} on={i === period} onClick={() => setPeriod(i)}>{name}</Chip>)}</div>
      <dl className="tiles">
        {(cost.ARS > 0 || !cost.USD) && <div><dt>Gastado en pesos</dt><dd>{money(cost.ARS, 'ARS')}</dd></div>}
        {cost.USD > 0 && <div><dt>Gastado en dólares</dt><dd>{money(cost.USD, 'USD')}</dd></div>}
        <div><dt>Gasoil</dt><dd>{liters(fuel)}</dd></div>
        <div><dt>Horas trabajadas</dt><dd>{hours(worked)}</dd></div>
        <div><dt>Fallas</dt><dd>{number(sum((r) => r.failures), 0)}</dd></div>
      </dl>
      {both && <div className="seg solo" role="group" aria-label="Moneda de los gráficos"><Chip on={currency === 'ARS'} onClick={() => setCurrency('ARS')}>Pesos</Chip><Chip on={currency === 'USD'} onClick={() => setCurrency('USD')}>Dólares</Chip></div>}
      {byMachine.length > 1 && <Bars title={`Gasto por máquina, en ${currency === 'ARS' ? 'pesos' : 'dólares'}`} marks={byMachine} format={(n) => money(n, currency)} onPick={(id) => go(`maquinas/${id}`)} />}
      {byMonth.some((m) => m.value > 0) && <Columns title={`Gasto por mes, en ${currency === 'ARS' ? 'pesos' : 'dólares'}`} marks={byMonth} format={(n) => money(n, currency)} compact={compact} />}
      {table.length > 0 && (
        <div className="card table"><h2>Máquina por máquina</h2>
          <div className="scroll-x"><table>
            <thead><tr><th scope="col">Máquina</th><th scope="col">Costo/hora</th><th scope="col">L/hora</th><th scope="col">Horas</th><th scope="col">Gasoil</th>{cost.ARS > 0 && <th scope="col">Pesos</th>}{cost.USD > 0 && <th scope="col">Dólares</th>}<th scope="col">Fallas</th></tr></thead>
            <tbody>{table.map((r) => (
              <tr key={r.machine.id}><th scope="row"><a href={`#/maquinas/${r.machine.id}`}>{machineName(r.machine)}</a></th>
                <td>{r.hours >= 10 && r.cost[currency] ? money(Math.round(r.cost[currency] / r.hours), currency) : '–'}</td><td>{r.liters && r.hours >= 10 ? number(r.liters / r.hours) : '–'}</td>
                <td>{r.hours ? number(r.hours) : '–'}</td><td>{r.liters ? liters(r.liters) : '–'}</td>
                {cost.ARS > 0 && <td>{r.cost.ARS ? money(r.cost.ARS, 'ARS') : '–'}</td>}{cost.USD > 0 && <td>{r.cost.USD ? money(r.cost.USD, 'USD') : '–'}</td>}
                <td>{r.failures || '–'}</td></tr>))}</tbody>
          </table></div>
          <p className="mu small">Solo cuenta lo que se anotó. Los litros y el costo por hora aparecen cuando la máquina tiene al menos 10 horas en el período. Pesos y dólares van siempre por separado.</p>
        </div>
      )}
    </>
  );
}
