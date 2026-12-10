"""Annual, incremental IRR with explicit undefined and multiple-root results.

Rates are fractions (0.10 is 10%). The root isolation follows the supplied
Microgrid reference engine: no starting guess can silently choose one IRR
when a non-conventional cash-flow series has several.
"""
import math
from decimal import Decimal, DecimalException, localcontext


def finite(value):
    return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)


def annual_irr(cash_flows):
    """Find every real IRR above -100%; only one certified root is eligible."""
    answer = {"value": None, "status": "NO_ROOT", "roots": []}
    try:
        raw = list(cash_flows)
        if any(isinstance(value, bool) for value in raw):
            return {**answer, "status": "INVALID_CASH_FLOW"}
        flows = [float(value) for value in raw]
    except (TypeError, ValueError, OverflowError):
        return {**answer, "status": "INVALID_CASH_FLOW"}
    if not flows or not all(math.isfinite(value) for value in flows):
        return {**answer, "status": "INVALID_CASH_FLOW"}
    if flows[0] == 0:
        return {**answer, "status": "ZERO_INITIAL_INVESTMENT"}
    if flows[0] > 0:
        return {**answer, "status": "NO_INITIAL_OUTFLOW"}
    if not any(value > 0 for value in flows):
        return {**answer, "status": "NO_SIGN_CHANGE"}
    try:
        with localcontext() as context:
            context.prec = 70
            tolerance = Decimal("1e-38")
            uncertain, repeated = [False], [False]

            def polynomial(coefficients, x):
                value, scale = Decimal(0), Decimal(0)
                for coefficient in reversed(coefficients):
                    value = value * x + coefficient
                    scale = scale * abs(x) + abs(coefficient)
                return value, scale

            def bisect_root(a, b, coefficients):
                fa = polynomial(coefficients, a)[0]
                for _ in range(512):
                    mid = (a*b).sqrt() if a > 0 and b > 4*a else (a+b)/2
                    fm = polynomial(coefficients, mid)[0]
                    if fm == 0 or b-a <= tolerance * max(abs(mid), Decimal("1e-300")):
                        return mid
                    if (fa > 0) == (fm > 0):
                        a, fa = mid, fm
                    else:
                        b = mid
                uncertain[0] = True
                return (a+b)/2

            def isolate(coefficients, top=False):
                c = list(coefficients)
                while len(c) > 1 and c[-1] == 0:
                    c.pop()
                while len(c) > 1 and c[0] == 0:
                    c.pop(0)  # x=0 is an infinite rate, excluded.
                if len(c) < 2:
                    return []
                scale = max(abs(value) for value in c)
                c = [value/scale for value in c]
                if len(c) == 2:
                    root = -c[0]/c[1]
                    return [root] if root > 0 else []
                nonzero = [value for value in c if value]
                changes = sum((a > 0) != (b > 0) for a,b in zip(nonzero,nonzero[1:]))
                if changes == 0:
                    return []
                lower = 1/(1+max(abs(value/c[0]) for value in c[1:]))
                upper = 1+max(abs(value/c[-1]) for value in c[:-1])
                if changes == 1:
                    return [bisect_root(lower, upper, c)]
                critical = isolate([Decimal(i)*c[i] for i in range(1,len(c))])
                points = [lower] + [value for value in critical if lower < value < upper] + [upper]
                roots, zeros = [], set()
                for i,x in enumerate(points):
                    value, magnitude = polynomial(c,x)
                    if abs(value) <= tolerance * magnitude:
                        roots.append(x)
                        zeros.add(i)
                        if top and 0 < i < len(points)-1:
                            repeated[0] = True
                for i,(a,b) in enumerate(zip(points,points[1:])):
                    if i in zeros or i+1 in zeros:
                        continue
                    fa,fb = polynomial(c,a)[0],polynomial(c,b)[0]
                    if (fa > 0) != (fb > 0):
                        roots.append(bisect_root(a,b,c))
                return sorted(roots)

            roots = isolate([Decimal(str(value)) for value in flows], top=True)
            rates = sorted(float(1/root-1) for root in roots)
            # Never serialize infinity/NaN, including diagnostic root lists.
            answer["roots"] = [rate for rate in rates if math.isfinite(rate)]
            if uncertain[0] or any(not math.isfinite(rate) or rate <= -1 for rate in rates):
                answer["status"] = "AMBIGUOUS_NUMERICAL"
            elif len(rates) > 1:
                answer["status"] = "MULTIPLE_ROOTS"
            elif repeated[0]:
                answer["status"] = "AMBIGUOUS_REPEATED_OR_CLOSE_ROOTS"
            elif rates:
                answer.update(value=rates[0], status="OK_UNIQUE")
            return answer
    except (DecimalException, OverflowError, ValueError, RecursionError):
        return {**answer, "value": None, "status": "AMBIGUOUS_NUMERICAL"}


def eligible(result):
    return result.get('irr_status') == 'OK_UNIQUE' and finite(result.get('irr'))


def discounted_payback(flows, years):
    """First year-end that recovers the cash outlay. Discount each year once."""
    result = dict(discounted_pbp=None, discounted_pbp_status='NOT_REACHED',
                  discounted_pbp_reversal_year=None)
    balance = flows[0]
    if balance >= 0:
        result['discounted_pbp_status'] = 'NO_INCREMENTAL_INVESTMENT'
        return result
    for amount, row in zip(flows[1:], years):
        balance += amount * row['factor']
        if result['discounted_pbp'] is None:
            if balance >= 0:
                result.update(discounted_pbp=row['year'], discounted_pbp_status='RECOVERED')
        elif balance < 0:
            result['discounted_pbp_reversal_year'] = row['year']
            break
    return result


def incremental_returns(financial, baseline=None):
    """IRR of undiscounted project-minus-BAU flows, reconciled to incremental NPV.

    The economic IRR uses the same cash flows as NPV, including the entered
    value of unserved energy. A separate financial IRR removes that modeled
    value from both the project and BAU before taking their difference.
    """
    if baseline is None:
        return dict(irr=None,irr_status='NO_BAU_REFERENCE',irr_roots=[],irr_basis=None,
            irr_scope='economic_including_ens',financial_irr=None,
            financial_irr_status='NO_BAU_REFERENCE',financial_irr_roots=[],
            incremental_cash_flows=[],financial_incremental_cash_flows=[],
            npv_cash_flow_reconciliation=None,discounted_pbp=None,
            discounted_pbp_status='NO_BAU_REFERENCE',discounted_pbp_reversal_year=None)
    project_rows, reference_rows = financial['years'], baseline['years']
    if len(project_rows) != len(reference_rows) or any(
        project['year'] != reference['year'] or not math.isclose(project['factor'],reference['factor'],rel_tol=1e-12,abs_tol=1e-12)
        for project,reference in zip(project_rows,reference_rows)):
        raise ValueError('Project and BAU cash flows must use the same years and discount factors for incremental IRR.')
    initial = -financial['net_capex'] + baseline['net_capex']
    economic_flows, financial_flows = [initial], [initial]
    for project,reference in zip(project_rows,reference_rows):
        difference = project['cash'] - reference['cash']
        economic_flows.append(difference)
        financial_flows.append(difference + project['unserved_cost'] - reference['unserved_cost'])
    expected = financial['npv'] - baseline['npv']
    reconciled = math.fsum([initial] + [flow*row['factor'] for flow,row in zip(economic_flows[1:],project_rows)])
    if not math.isclose(reconciled,expected,rel_tol=1e-10,abs_tol=1e-7):
        raise ValueError('Incremental cash flows do not reconcile with NPV versus BAU.')
    economic, cash_only = annual_irr(economic_flows), annual_irr(financial_flows)
    return dict(irr=economic['value'],irr_status=economic['status'],irr_roots=economic['roots'],
        irr_basis='Versus BAU',irr_scope='economic_including_ens',
        financial_irr=cash_only['value'],financial_irr_status=cash_only['status'],financial_irr_roots=cash_only['roots'],
        incremental_cash_flows=economic_flows,financial_incremental_cash_flows=financial_flows,
        npv_cash_flow_reconciliation=reconciled-expected,
        **discounted_payback(financial_flows,project_rows))
