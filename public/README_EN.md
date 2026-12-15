# Engreen Energy Studio — calculation guide

## New projects, cost estimates and Excel input

After **New project**, choose **Skip guide** or **Continue to project setup**. Saved and imported projects open directly. **Model assumption** describes the calculation implied by the current inputs. Growth studies lasting more than six years can optionally estimate intermediate energy balances in **Operating rules**. Cash flows are calculated annually. Estimates limit generator output to available operating hours, excluding waiting and startup during outages.

- **Standalone BoQ** uses installed component prices and manual extras. Your optional purchasing list stays independent.
- **Import additional costs** keeps installed prices for PV, battery, PCS, generator and network. Check the linked extras under **Investment costs** for charges already included in your quotes.
- **Full BoQ** uses unit prices from **BoQ workbook** or the **Detailed BoQ** screen. At 500 per kWp, 100 kWp costs 50,000 and 150 kWp costs 75,000. A fixed engineering fee stays the same.
- **Include in budget** controls which active costs count towards a limit. Clear **Use** to leave an additional item out of both investment and budget.
- **Optional procurement BoQ Excel** creates a separate purchasing document. Use **Back to…**, **Return to…** beside the download, or **Esc** to return to the same point in the project with your draft saved.
- In **Load growth & users**, choose **Add demand categories**, then **Paste connected users from Excel**. Copy one row per category with the name followed by annual counts. English or Italian headers may include an **Opening** or **Anno 0** column. A repeated profile accepts a single value by default. Choose **Set connected users by year** for more columns. Review the preview before selecting **Apply pasted values**. Counts must be non-negative integers. Select the decimal separator for ambiguous numbers.

## Optimization precision and search coverage

In **Optimization settings**, choose how to evaluate designs independently of the search method and cost detail.

| Precision | How designs are compared |
| --- | --- |
| **Quick** | Project the reference year over the economic life. Recalculate the selected design on the project schedule. |
| **Standard** | After Quick screening, compare up to 8 single-objective candidates or 24 multi-objective candidates on the project schedule. Also include the screened design with the lowest gross investment and check adjacent sizes for up to three rounds. |
| **Detailed** | Evaluate every candidate considered by the search on the project schedule. |

New projects use **Standard**. Older files without this setting retain **Quick**. Screening uses year 1 for repeated profiles or year 5 for demand growth, capped at the last available year. All levels coincide for a one-year study.

To compare **every admissible size over every simulated year**, choose **Detailed** with **Complete search** and switch off intermediate-year estimates in **Operating rules** if available. Detailed respects any enabled estimates. Standard can screen an entire grid and still verify only a subset over the project life. Its final Pareto frontier uses only designs checked over the project life.

If the grid exceeds the simulation cap, input validation blocks a genetic search when the cap is at or below the population size. Raise the cap or reduce the population. Generation counts exclude initialization. **Fast search** distinguishes reaching the cap from exhausting the grid.

## From review to PDF

- **Basic** groups populated technical inputs. **Advanced** shows them in full. Switching views preserves values. **Review & run** shows assumptions by scenario and an indicative runtime. Timing from previous calculations can refine estimates in the same browser.
- Under **Results overview → Energy and financial checks**, inspect energy balances, cash flows and recalculated NPV for the project and any configured BAU. These checks cover arithmetic consistency. Estimated years are distinguished from simulated years.
- **Cost of the next size** shows the extra investment for the next PV or BESS step and any shortfall against the budget. A step costing €1,900 with €1,200 remaining requires another €700.
- In **Financial KPIs**, immediately before **Review & run**, choose the figures for your report. **Essentials** starts with CAPEX, economic NPV and IRR, discounted payback, PV + BESS LCOE and EBITDA where applicable. **Cash returns** focuses on cash flows. Use **Select all**, **Clear selection** or individual checkboxes to adjust the list. Indicators requiring BAU appear only for comparable cases.
- **Edit KPIs** lets you change the headlines after calculation without altering the optimization objective or results. The dashboard, Business Plan, executive PDF and **Financial KPIs** sheet in financial, combined and detailed Excel reports use the same selection. With an empty selection the KPI sheet is omitted. Cash-flow schedules, comparison tables and checks remain available. Your project JSON, run JSON and detailed workbook retain your preferences.
- In **Executive Summary**, select a year for energy flows and operating impacts. NPV and IRR cover the study life. Revenue, OPEX, EBITDA and operating savings use the selected year. BAU comparisons and emissions depend on enabled options. Choose **Print / Save PDF** and select PDF in the browser print dialog.
- The scenario workspace saves a local version before you start editing a scenario, add or remove scenarios, or change study mode. Consecutive edits to the same scenario share one checkpoint. Restore versions from **Open saved project**. Recalculate changed inputs before exporting results. Filenames include the project, date, time and the scenario where applicable.

## Define the system before entering its inputs

In Project setup choose Grid connected or Off-grid, then include Solar PV, Battery storage (BESS) and/or Diesel generator. New projects start with these three technologies unchecked; grid supply follows the connection choice. Excluded equipment does not require capacities, fuel data, efficiencies or prices. Project battery power equals capacity times C-rate. The BAU can use its existing PCS power. An enabled BAU has its own equipment selection and may include diesel even when the project does not.

Optional details are Demand categories, Additional annual revenue, Export electricity to the grid, Distribution network and connections, Additional project costs, and Emissions assessment. With categories off, only total demand is used; no user counts or shares are invented. Additional annual payments are zero when excluded. With export off, no selling price or export limit is required and surplus is stored within the available battery limits or curtailed. With distribution off, demand is evaluated at its connection point without additional distribution losses or network costs. Additional project costs enables the detailed ADV items; selected generation and storage equipment costs remain required. Enter an explicit zero for an active item already included in another quote.

Selections control navigation, inputs, profile columns, BoQ rates, scenario variables and required-field checks. A missing common annual value produces one message, while genuinely different annual values keep separate checks. The displayed dispatch order contains only included sources; PV always serves load first. Without grid supply, battery precedes diesel when included and available.

The public system_options.json file declares every selection-to-input and BoQ relationship. Both the website and system_config.py use these rules. Unchecking equipment retains entered editor values; the calculation copy sets excluded sizes, ranges, costs and contributions to zero, using neutral constants only in unused denominators. A scenario change or selected-size override cannot silently re-enable an excluded component. Include it in Project setup first. For projects with explicit selection, the lump-sum BMS item applies only to a positive battery capacity.

The exported Excel report includes System setup with the same selections. Rerun after changing them; changing a selection alone does not create updated results. Neutral excluded inputs remain visible in the report. Project JSON also retains inactive editor values. Legacy files without explicit selection retain their original engine semantics; importing them into the site preserves existing economic details and derives the initial component list from the declared sizes/ranges for review in Project setup.

## Repeat a day or short profile

Load profiles accepts one complete day: 24 hourly, 48 half-hourly or 96 quarter-hourly rows. Multiple whole-day patterns are supported too. Set template to one day adjusts the template row count to the chosen step. A single-column CSV with load_kW or load_kWh is accepted.

Repeat a day or short profile offers One full year or Custom number of days (1–366). Select a supplied profile and a local start time. The start is derived from supplied timestamps when available, otherwise it must be entered. Existing timestamps must be complete and consecutive; gaps and duplicates are rejected. If all timestamps are absent, they are created from the explicit start and time step. Every source row requires load data; kW and kWh must agree when both are supplied.

Output rows = days × 24 / step_hours. Source row = output interval index modulo pattern row count. Interval kW/kWh are copied, never multiplied. The final cycle is truncated as needed. A complete year follows the actual calendar from the chosen start and contains 8,760 or 8,784 hours. A 29 February start needs another date in full-year mode.

Load and priority load only leaves solar production, grid availability and prices to be completed separately. All supplied columns repeats those too; a repeated solar day has no seasonal variability. Retrieve PVGIS after expanding demand for a seasonal annual production series. Random blackouts are generated on the expanded calendar at run time.

Stored battery energy carries across every interval and every repeated day. There is no daily SOC reset. All generated intervals are simulated; Years continues to select each economic year's profile. Custom shorter periods require explicit annualization: annual energy and variable costs = simulated totals × 8760 / simulated hours. A full year uses factor 1. There is no second multiplication by the copy count.

Annual profile check is always visible. It counts rows × time step, compares against 8,760 hours and flags short profiles for review or repetition. A valid 8,784-hour leap year is identified separately. Gaps or duplicate timestamps prevent a complete-year indication even when row hours total 8,760. An explicitly annualized sample remains labelled as a sample. After expansion both original-pattern hours and generated hours are shown.

The original pattern is retained in project JSON and the exported Profile patterns worksheet. Profiles contains the actual expanded inputs. Methodology sources record the dates, duration, repeated columns and annualization factor. Repeating again uses the saved original pattern. Restore original pattern restores those rows and the earlier temporal treatment, replacing any edits to expanded rows. A new profile upload replaces the dataset and clears earlier repetition records.

## Guided setup and required inputs

Back and Continue guide the study. Continue validates the current page; shortcuts to later setup pages also check earlier pages. Go to field opens the relevant page, annual category or 100-row profile segment and focuses the input. PV, BAU, grid and GA pages depend on the selected study. Earlier pages remain editable.

Blank is not zero. New projects do not infer demand, location, prices, capacities or spending limits. Deselect absent components in Project setup. Enter 0 explicitly for an active cost item you want to exclude. Choose None, Separate or Shared for budgets and supply the applicable amounts. ADV reference quotes are not applied to new projects. Imported values are preserved.

The only offered missing-input defaults are a 1-hour step, 90% BESS round-trip efficiency, 50% initial SOC and 0.5 C-rate. Each requires an explicit Use default click. Efficiency is displayed as a percentage and stored as a fraction (90% = 0.90). Accepted suggestions and their timestamps are retained in project JSON and Excel source metadata. Other visible operating assumptions must be reviewed before running; they are not offered as substitutes for missing inputs.

Location and UTC offset are required for a PVGIS request, not when an existing production profile is supplied. Retrieved AC production already includes PVGIS losses; no second PR is applied.

Review & run summarizes the study. Check all inputs validates scenario-specific requirements and invokes the shared engine's validator. Editing inputs invalidates the previous confirmation. Confirm the assumptions, then simulate or optimize. Validation itself does not run an optimization.

Only mathematically inactive fields receive neutral engine placeholders: unused size ranges, disabled BAU sizes and off-grid grid capacity are zero; unused constant tariffs are zero when profile prices apply; absent-battery efficiency and C-rate are 1 with 100% initial SOC; absent-diesel price is 0 with yield 1; unused retail tariffs are zero. These are not assumptions for active equipment. Preparation does not alter the entered project. Inputs activated by a scenario must be provided too.

Configure the project on the site. Excel is optional: it records inputs, native calculation formulas and the three result views. No generative AI is used during data import, sizing, dispatch or financial calculations.

## Workflow

1. **Project:** choose Grid connected or Off-grid, economic life, interval duration, objective and optional BAU. `Use my sizes` simulates entered capacities; `Optimize sizes` searches only components marked Optimize.
2. **Load profiles:** enter rows directly, paste a table, or import Excel/CSV. Creating blank intervals creates dates only. A missing load is never invented. A file import replaces the profile dataset; pasting or creating a new profile adds a separately named profile.
3. **Load input pathway:** in Project setup select **One annual profile, repeated** (year 1 demand reused for the entire economic lifetime) or **Up to five years of demand growth** (years 1 and 5 supplied, 2–4 optional/interpolated, Quick and Standard screening on year 5). Configure customer numbers in **Load growth & users**. Economic life is independent from how many source annual profiles are supplied.
4. **Supply / Components / Scenarios / BoQ:** review physical rules, fixed sizes or ranges, grants, costs, budgets and outages. New-project equipment prices are blank and must be entered explicitly. The calculation currency is the default for entered prices and budgets. Optional source currencies let equipment purchases, local revenues, operating costs and budgets use different currencies. Labels always show the currency of the entered amount; changing a label does not rewrite it.
5. In **Review & run**, select **Check all inputs**, confirm the assumptions, then calculate. Results are not created from incomplete data.
6. **Energy:** compare Suggested and Selected sizes. Edit any selected capacity to run a fixed-size resimulation. This updates Energy, Business Plan and BoQ together. It does not perform a new optimization. Budget and continuity failures remain visible. Accept the selected design when satisfied.
7. Inspect interval results and charts, edit chart window/title/colours, and download JPEG or full dispatch CSV. Export Excel if wanted. Save a project JSON or a new local snapshot to retain the project. Browser snapshots are local to that browser; exported files are portable.

## Input conventions

Use **Review & results** to open optimization settings and review inputs. The project overview links to each active section.

In Annual assumptions, one value applies to all years by default. `Set values by year` opens individual values for that parameter only. Imported annual differences stay intact. Turning customization off explicitly applies the Year 1 value to all years.

### O&M and replacements by component

Enter base component maintenance and replacement costs first in **Costs & funding → Operation & lifecycle costs**. Then open **Yearly financial adjustments → Annual financial and lifecycle factors**. In **O&M and replacement factors**, blank cells follow the **Default** row. A component value replaces the default. Use **1.03** for a 3% increase over the base cost or **0** to remove that cost. Select **By year** to vary one component’s factors over time and **Use defaults** to reset both. Replacements apply only in scheduled years.

The project and BAU apply the same factors to their respective costs. In **ADV itemized**, monitoring follows the PV factor and repairs follow each component’s cost share. Payroll, billing and unallocated repairs use **Default**. Initial CAPEX stays unchanged. Existing projects keep their previous factors.

## General scenarios and sensitivity

Every scenario has a name, enabled flag, budget/outage controls and a list of variable/value changes from the base project. Unspecified values are inherited. Supported changes cover operating rules, tariffs, reliability targets, component sizes/ranges/grants/O&M, BoQ prices and quantities, GA settings, and annual users/profiles/economic values. Each enabled scenario is evaluated independently using its resolved input set; BAU is recomputed consistently for that set.

Annual changes can apply to all years or to one economic year. Specific-year changes take precedence regardless of list order. Duplicate changes to the exact same target are rejected. For expansion select a previously supplied load-profile ID; no load is derived from changing user counts.

The sensitivity generator creates one visible scenario per explicit value of one variable. It copies the selected source scenario, replaces that variable and retains its other changes. It does not silently create a Cartesian product. Multiple variables can instead be edited together within any named scenario. Generated cases must be reviewed before running.

Time-step, economic horizon, base currency and raw PVGIS request parameters are project-level inputs, not scenario overrides: changing those requires preparing the corresponding data explicitly. The PVGIS request is retained on the site. Existing supplied production/profile data, not speculative new weather data, feed the simulations.

The Excel report has a visible Scenario changes record and, when needed, Scenario inputs containing each case's resolved values. Output formulas link to the correct case values. The three output views remain Energy, Business Plan and BoQ. The base assumptions are not overwritten by a scenario.

## Profile and annual-input details

- `Time step (hours)`: 1 = 60 minutes, 0.5 = 30 minutes, 0.25 = 15 minutes.
- Timestamp: `YYYY-MM-DD HH:MM`, interval **start**, local standard time without daylight-saving shifts. Rows for each profile must be chronological, equally spaced and unique. No automatic compression of gaps.
- Supply average power `load_kW` **or** interval energy `load_kWh`. `kWh = kW × step_hours`. If both are filled, they must agree. Use decimal points when pasting CSV/TSV.
- Each profile has an explicit name. `Full year` requires exactly a complete calendar-anniversary year, including leap-day hours when applicable. `Annualize sample` must be selected explicitly for shorter profiles: annual energy/costs = simulated sample totals × 8760/sample_hours. This scaling is not a chronological annual reliability simulation.
- The same profile can be selected for all economic years. It is not expanded from user counts. Supplied annual profiles determine growth. The fixed conservative margin is applied once in every year: adjusted load = supplied load × (1 + margin/100), with no compounding.
- Households, businesses and anchor-load counts are explicit annual inputs. Energy shares must total 100% each year. Category load = adjusted total load × share/100. A positive share with zero users stops validation. These are allocated shares, not separately measured category profiles.
- Annual price/O&M/replacement/unserved multipliers refer **directly to the base value**, not to the previous year. For a cumulative 3% path, enter 1, 1.03, 1.0609, etc. Discount rates are year-specific and compound instead.
- Priority load is part of total demand, never additional. It cannot exceed total demand.

## PV, grid and diesel

AC-factor mode: PV_kW = installed_kWp × factor. Irradiance mode: PV_kW = installed_kWp × plane-of-array irradiance_W_m2 / 1000 × PR. This is a simplified constant-PR conversion, not a detailed inverter or module-temperature model.

The optional PVGIS request uses the official JRC v5.3 series API, 1 kWp crystalline-silicon fixed system and the user’s coordinates, tilt, azimuth, weather year, database and losses. `P/1000` is the AC production factor. PVGIS losses are already included: no second PR. UTC hourly samples are assigned to their containing hour, shifted using the selected fixed UTC offset, matched by month/day/hour and averaged over each target interval. Sub-hourly intervals reuse hourly means; they do not create measured sub-hourly variability. A missing leap day stops the request unless the user explicitly chooses the 28-February rule. Request details and retrieval date are saved.

Grid availability is either supplied 0/1 or a seeded random calendar. Random mode assigns exactly the requested number of unavailable intervals per day/ISO week/month, with random event lengths and positions. A partial period gets the same quota; an impossible quota stops the run. Same seed/year gives the same calendar for a given scenario, shared by BAU and project. Different quotas are separate random realizations, not necessarily nested outages.

Off-grid always has zero grid import and export. All model PV is assumed island-capable; grid-forming hardware, protection and synchronisation are not assessed.

Diesel output is limited by continuous kW. BoQ kVA = kW / power factor. Startup delay is exact elapsed time, independent of the input time step. A 5-minute delay inside an hourly interval is solved as 5 minutes of startup followed by 55 minutes of service; a longer delay carries into following rows. Powers are assumed constant within each input row and reported as interval averages. SOC is updated sequentially. Choose an immediate start at each outage or a demand-triggered start: at the row boundary, PV and BESS above the protected reserve must be able to cover the entire row, otherwise startup begins. Once ready, diesel stays available until the grid returns. Off-grid has one continuous event. Startup may supply all load or priority load only; intentional non-priority shedding remains visible in unserved energy, reliability targets and costs. After startup choose battery coverage (all, priority only, or disabled) and battery/diesel priority. Optional diesel recharge is load-first, uses spare generator and PCS power, respects charge efficiency and targets either the technical SOC floor plus reserve or full capacity. There is no charging while discharging within a phase. The average row can show both when discharge during startup precedes charging during service. Total diesel output, fuel, cost and emissions include recharge. This does not automatically size a startup reserve or change the initial SOC. These remain explicit inputs. The same controls apply to BAU and project, with their respective physical sizes. Backup mode permits diesel only without grid; Dispatchable permits the selected residual dispatch order with grid. Fuel litres = generated kWh / electrical yield_kWh_per_litre. Fuel cost = litres × annual price_per_litre. No no-load consumption, minimum output, startup fuel or nonlinear fuel curve is represented.

## Dispatch and storage, every interval

1. Bus demand = adjusted end-user demand × (1 + distribution loss ratio), matching the ADV definition of an additional load-side loss.
2. PV serves bus demand first. Surplus charges the battery, then exports within the grid export limit, then is curtailed.
3. Remaining load follows the specified order of battery/grid/diesel when the grid is available. In a blackout the selected startup and service controls apply. There is no knowledge of the next blackout or future prices.
4. Unserved end-user demand = remaining bus deficit / (1 + loss ratio). Non-priority demand is shed first.
5. Charge/discharge efficiency = square root of round-trip efficiency. SOC_next = SOC_start + charge_kW × dt × efficiency − discharge_kW × dt / efficiency. SOC carries across intervals within a year. At each new year, Continuous carries the previous state forward and Repeat initial state restores the configured starting conditions.

Technical floor = battery_kWh × (1 − DoD). With grid, the protected floor is min(capacity, technical floor + reserve_kWh). During startup the technical floor applies. With a generator the reserve stays protected before a demand-triggered start and, when reserve enforcement is enabled, after startup. Without a generator the technical floor applies during outages. A reserve is a discharge restriction, not a promise that energy will be available; PV-only charging may not replenish it. The reserve is stored DC energy; useful AC output is reduced by discharge efficiency and the kW limit. Charge and discharge cannot occur simultaneously within one phase.

Project BESS power always equals capacity_kWh × C-rate. Enter the C-rate in Component sizes. It stays fixed throughout each optimization, which varies battery energy capacity only. At 200 kWh and 0.5 C the BESS has 100 kW. Selected-size edits, component costs, dispatch, reserve checks and Excel formulas use the same relation. A minimum power requirement can therefore impose a minimum energy capacity at the chosen C-rate. BAU power remains a fixed physical reference and may use its own installed PCS rating. Legacy projects with independent project power retain their previous inputs in the update record and require a C-rate before recalculation. Temperature, cycle degradation and equipment catalogue constraints are outside the current model.

## BoQ, grants and budgets

The ADV item structure, quantities and selective tax bases are preserved in the BoQ formulas. User-approved corrections:

- Spare meters use the meter unit price (ADV row 65), not the internal wiring price.
- Container count is an explicit input; the ADV incomplete capacity IF could return zero from 250 kWp upward.

An optional PCS line is added separately. Set its rate to zero only if the battery quote already includes it. Fixed/lump-sum items and the ADV shipping rule `1 + ROUND(PV_kWp/shipping_capacity,0)` are retained; review their applicability even for a zero-PV design. Streetlights retain main-line-length/spacing without integer rounding. EPC retains the ADV base excluding logistics. These are visible conventions, not engineering sizing certificates.

Gross asset cost bases: PV = items 21+22+23+75; battery = 24+25; PCS = 30; diesel = 28; distribution = subtotals 46+60+70. Other cost = total minus these bases. Component grants apply to those gross bases; the other-items grant applies to the remainder. Net initial investment = gross BoQ − grants − community contribution. Funding cannot exceed investment. Grants do not reduce physical quantities, O&M bases or budget consumption.

Separate limits apply to selected PV and battery plus PCS costs. A shared limit covers selected initial costs before grants. Excluded spending stays in the financial results. Optimization rejects over-budget candidates. Fixed designs report any excess.

Currencies have three explicit roles. **Input currency** is the currency of each entered equipment quote, tariff, fuel price, operating amount, BAU amount, contribution or investment budget. **Calculation currency** is the common currency used for project and BAU cash flows, budget checks, NPV and LCOE. **Reporting currency** is used by the dashboards, financial and scenario comparisons, Pareto monetary axes and Excel outputs. Projects without source-currency assignments retain their earlier single-currency input behavior.

For each foreign input currency, enter a positive fixed rate in the form **1 input-currency unit = X calculation-currency units**, with its date and source or manual planning assumption. Conversion takes place exactly once, after scenario overrides are resolved and before financial calculation. Original source amounts and assignments remain in the saved project. Normalized calculation records contain no active foreign-currency assignments, so reusing them cannot convert the prices twice. Imported tariff values are preserved at import; their header currency must match the configured purchase or revenue source currency. Saved repeating-profile patterns retain coherent tariff units as well.

Reporting uses **1 calculation-currency unit = X reporting-currency units**. Monetary inputs and outputs in the exported formula workbook are consistently converted to the chosen reporting currency, including BAU, budgets, NPV, LCOE, cash flows and price columns. The **Currency assumptions** worksheet records the source amounts and rates. Reimported report inputs are already in the reporting currency and are not converted again. Energy, capacities, percentages, discount factors and IRR are not scaled. The raw project JSON preserves the calculation basis and original entered amounts.

Rates are fixed assumptions for the entire economic horizon; the model does not forecast exchange-rate movements or transaction spreads. Changing a currency label preserves its entered numbers and requires review. Changing the calculation currency invalidates source rates recorded for a different pair. Changing reporting assumptions requires recalculation before the new displayed results can be used. For identical calculation/reporting currencies the rate is 1 and no date/source is needed. The ECB button retrieves official reference rates and computes a cross rate from EUR quotes; unsupported currencies require manual assumptions. ECB reference rates are not transaction prices.

## Financial model

DF_0 = 1; DF_t = DF_(t−1) / (1 + discount_rate_t/100).

Cash_t = retail sales + connection fees + export revenue + capacity revenue − grid purchases − diesel fuel − O&M − unserved-energy cost − replacement + residual value.

NPV = −net initial investment + sum(Cash_t × DF_t).

When BAU is enabled, the objective NPV is project NPV − BAU NPV; absolute values are also shown. BAU uses fixed capacities, the same total demand/calendar/tariffs and an explicit initial CAPEX (zero for sunk investment). It is resimulated for consistency in each scenario.

`Export only`: self-consumption is an avoided cost, not a sale. `Retail and export`: actual served energy is allocated to categories and billed at their annual tariffs; positive increments in user counts generate connection fees. Year-one counts are all considered new connections. Capacity revenue is an explicit annual input.

O&M is either gross component asset bases × annual percentages or the ADV itemized staffing/monitoring/repair/billing calculation; the two are not added together. Each component can have one explicit replacement year (0 = none). Replacement = gross asset base × replacement percentage × year multiplier. A replacement is a financial event only; battery ageing/recommissioning is not simulated.

Residual value = gross asset base × residual percentage, received in the final economic year and discounted from that year. It is **not** automatically prorated from remaining useful life. The percentage is an explicit assumption, and refers to gross replacement value, not the grant-reduced cost.

PV + BESS LCOE = discounted direct gross PV, battery and converter costs including maintenance and replacements less residual value, divided by discounted PV generation after curtailment. Exports and battery charging are counted once at generation. The indicator is unavailable when useful solar generation is zero.

Final simulation keeps the chosen sizes and applies annual inputs. When intermediate-year estimation is enabled, simulated years 5 and 20 anchor intermediate annual estimates on a 20-year study. The extra supply needed after PV losses, storage, exports and curtailment is split by year 5 grid and diesel energy shares, subject to capacity. When both shares are absent, the final year's mix is used if available.

ADV corrections beyond BoQ: the initial investment occurs at year zero (not inside Excel NPV); one explicit discount path replaces inconsistent fixed rates; the PV + BESS LCOE discounts direct costs and useful PV production separately; diesel fuel comes from dispatch instead of an arbitrary percentage; billing is based on the current year. The dispatch is chronological and applies battery efficiency only to battery flows.

## Genetic algorithm

An individual is a vector of component capacities within the input ranges. Fixed/unselected components remain fixed; linked battery power follows C-rate. A seeded first population includes boundary combinations and random candidates. Every candidate receives the same scenario calendar. Duplicate designs are cached.

For each candidate the model checks investment and budget and ranks the design using the selected optimization precision. It then evaluates the selected capacities using the actual project schedule. `Max NPV` first minimizes continuity-target violation, then maximizes NPV. If no design is feasible it returns the least violation found with a warning. Violation is the sum of total and priority kWh exceeding their allowed limits; these can overlap when priority equals all load. `Max load served` minimizes total unserved kWh first, then discounted technical cost (NPC). This is a lexicographic order, not an undisclosed penalty tariff.

Tournament selection chooses parents; arithmetic crossover mixes their capacities; mutation replaces a gene with a new random value; elites survive unchanged. Repeat for the specified generations. The log reports best-so-far NPV and number of unique evaluated designs, so an unchanged NPV does not mean no alternatives were tested. Population/generations trade runtime for search coverage. There is no certificate of global optimality. Use repeated seeds or an independent comparison for design assurance.

## Traceability and limits

The source viewer exposes `model.py` (validation, dispatch, BoQ, finances, GA), `project_io.py` (imports and official data retrieval) and `reports.py` (Excel formulas/charts). JSON records retain inputs and provenance; Excel retains profiles, assumptions and formulas. Editing selected-size cells recalculates in Excel. Structural changes such as adding years/scenarios, changing profile mappings or dispatch order require a new site run.

This is an interval energy/economic model, not a transient electrical or protection study. The best found design is not a guaranteed optimum. Annualised samples do not prove year-round continuity. Large multi-year/multi-scenario calculations and full formula Excel exports require browser memory/time; Excel's row limit is checked before export. Full dispatch CSV and JSON remain available. No AI calls or external upload of load data occurs: PVGIS receives location/PV settings, ECB receives currency codes. The browser loads its Python runtime from the Pyodide CDN.

Official sources: [JRC PVGIS API](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/using-pvgis-5/api-non-interactive-service_en), [ECB reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html).

## Opening and saving projects

Each visit starts at the welcome screen. Choose New project, Open saved project, or Import project file. The site does not reopen the previous draft automatically. The saved-project list loads immediately, includes the latest autosaved draft and named versions, and distinguishes an empty list from a storage error. Back returns to the preceding screen without changing the open project.

In **Open saved project**, choose **Delete** next to a version or **Select multiple** for a group. Check the names and dates before confirming. **Undo** restores the last deletion until you leave the list or delete another entry. Go **Home** before removing the active draft. Other versions and downloaded files stay intact.

An active project saves its inputs, results, selected sizes, table page and chart settings in this browser. Home finishes saving the current draft before returning to welcome. Choosing a different project, a new project or imported project inputs preserves the previous work as a separate version first. Explicitly opening a saved project starts at Project overview. Download project keeps a portable snapshot for another browser or device.

Before migrating an older automatic draft, the site keeps an untouched copy available in Open saved project. An update notice lists changed rule meanings and newly added controls. Existing input values are retained. Acknowledging the notice is stored with the project; previous results remain marked for recalculation when their calculation inputs or revision change. Browser storage belongs to this device and browser; it is not a cloud project account.

## Visual planning and results

The guided setup groups only the sections used by the current project. Its stage buttons show where you are and the next section in the actual route; visiting a section does not mark its inputs as complete. Results become available in this navigation after a calculation.

Project overview includes a schematic of the enabled candidate equipment, electricity bus and load. Click a component to open its capacity inputs. Fixed capacities are final installed totals; optimization ranges distinguish new additions from retained equipment. PCS power follows the chosen independent-size or C-rate rule. Missing values are shown as To define. The schematic uses the current single aggregate PV component.

The results overview includes annual demand coverage and the source composition at the electricity bus. Choose an economic year to inspect its saved totals. Battery charging is separate from energy delivered to load, so storage is not counted twice. Distribution losses, exports, unused PV and battery conversion losses remain visible. Missing totals are labelled unavailable and inconsistent balances are flagged. Annualized samples retain their displayed scaling factor; they are not annualized a second time for the charts.

## Reserve inputs during diesel startup

With a battery and a diesel generator, enable the optional FLEXZA reserve under Operating rules. It starts off in new projects. The startup delay defaults to five minutes. Minimum load to start is a percentage of diesel rated power. Zero leaves the start command unchanged. A running generator may deliver less than the start threshold.

The minimum reserve equals the selected percentile of critical power plus extra power, multiplied by the startup delay in hours and divided by discharge efficiency. The percentile is measured at the system bus and includes zero-demand intervals. At 100% this selects the peak.

The conservative candidate-design checks do not apply merely because BESS and diesel exist in BAU. BAU keeps its normal reserve, startup and SOC assumptions. Selecting candidate components with a zero size still subjects that design to the active reserve checks.

## Service maxima, currency and grants

Average service is fully served hours divided by hours with demand. Missed periods remain visible under Warnings. Estimated years use interpolated service hours. Select Each period for stricter checks with full simulation. Total and critical unserved-energy limits start off independently. Enable the critical limit at 0% to require full critical supply. Disabling a limit retains its entered percentage, removes that feasibility restriction, and keeps shortages and their economic costs in the results. The selected objective still applies. Existing projects retain enabled limits. Choose the calculation currency in Project setup before entering monetary assumptions; annual price fields show their configured input currency and unit. Optional source-currency assignments and fixed rates are configured under Currencies and exchange rates. Existing currency codes and amounts are retained until explicitly edited. Grants by component are entered in Prices & funding using the existing component grant percentages. PV, BESS energy, PCS, diesel and distribution have separate gross BoQ bases; the grant on remaining costs applies to the remainder. The distribution grant is linked to distribution costs even off-grid. Grants and community funding reduce net initial investment, not gross CAPEX, O&M bases or budget consumption. The report retains these switches and percentages and includes a native Excel service-target check.

## Preliminary financial analysis or detailed BoQ

In Project setup, choose **Standalone BoQ** to use **Costs & funding → Investment costs**. New projects start in this mode. Existing projects keep their original settings and prices.

Gross CAPEX equals base costs plus active items. To enter your entire estimate from scratch, set the relevant base prices to zero. A blank required price is incomplete. Select **Add cost item** and enter a description and rate in the calculation currency. Clear **Use** to exclude an item while keeping its inputs.

- **Fixed** multiplies the entered quantity by the rate. Use quantity 1 for a single amount.
- **Per unit** multiplies the rate by newly installed capacity. The optimizer updates this quantity for each design.
- **Percent** applies to base costs plus active fixed and unit items in the selected scope. Enter 5 for 5%. Each percentage excludes all other percentages.

**Project** items apply to the whole investment. Component items apply only to new equipment or an included network. They follow the component grant, budget and lifecycle rules. The shared budget covers gross CAPEX. The BAU has a separate upfront investment and excludes project additions.

For a preliminary calculation, the Business Plan shows the active items. In the complete Excel export, **CAPEX lines** holds the input rows, including excluded items. Changing a rate or fixed quantity updates the linked investment formulas. Change the structure or enabled status on the site and rerun.

Selecting Detailed BoQ restores the item prices, quantities and tax bases. Switching methods keeps both input sets but does not infer or convert one estimate from the other. Cost-method scenario assumptions are retained and inactive when the other method is chosen. The method is selected for the whole project. A preliminary Excel export contains a native Investment summary and the financial KPIs; it does not contain a computed BoQ sheet. Original detailed price inputs are retained in a hidden input sheet for reuse. Selected capacities and unit costs recalculate the native financial formulas. A detailed report retains the ADV BoQ format. Review and rerun after changing investment method or structural inputs.


## Optional BoQ workbook in two currencies

Open **BoQ workbook** from the project menu. The draft is saved with the project. In **Review**, link only extra costs or use the full workbook. Linked changes update the CAPEX breakdown and require a new calculation. The downloaded Excel file is an independent copy.

Workbook equipment quantities are for purchasing. In **Full BoQ** the optimizer prices new PV modules, structures and inverters per kWp, batteries per kWh and generators per kVA using the power factor. Include PCS in the battery quote or add a manual PCS price per kW. Fixed items use entered quantities. Linked percentages follow their eligible workbook items and exclude manual additions.

1. In **Details**, check the project title and location. Choose two different three-letter currency codes. Enter a positive exchange rate as the number of units of the second currency per unit of the reference currency, for example ZAR per EUR.
2. Enter quantities or use **Copy equipment sizes** when available. It copies new capacity from the selected result or available fixed inputs, excluding retained equipment. Check PV (kW), battery storage (kWh) and generator capacity (kVA). You can edit the quantities for modules, mounting structures and inverters separately.
3. Enter unit prices in the reference currency. **If you don't have a cost, enter 0.** The item stays in the workbook. If you change currencies, re-enter the exchange rate and check the existing prices, which stay unchanged.
4. In **Review**, check section subtotals and the overall total in both currencies, then select **Download BoQ Excel**. Formulas update the totals when you edit quantities, prices or the exchange rate in Excel.

## Discrete sizing and budget comparison

Set a size step for each independently optimized capacity. The grid is minimum + n × step and never exceeds the entered technical maximum. C-rate links PCS power to the BESS energy grid. A maximum that is not on the grid is rounded down to the last allowed size; unused budget can remain.

Fast search samples a reproducible subset, including budget-boundary, demand-scale and nearby candidates. Its maximum simulated designs and generation settings are visible; it does not prove a global optimum. Complete search checks every combination on the chosen grid, up to 100,000 combinations per solution; larger grids require larger steps, lower technical limits or Fast search. Exact non-negative investment costs prune unaffordable size ranges before dispatch; shared budgets are checked on every combination.

Budgeted optimization calculates two results: within the entered gross-cost budget and without the spending limit. Both use the same inputs, technical bounds, size steps, blackout calendar and BAU. The constrained result is also a seed for the unrestricted search. Best objective prioritizes the selected objective after service and reserve targets; Use available budget prioritizes utilization after those targets and uses the objective to break ties. The unrestricted solution always uses the selected objective. A result that fails a service, reserve or budget constraint is explicitly flagged.

Both results, selected sizes, search resolution and checks are retained in project/run JSON. Excel adds linked Budget comparison and Sizing search sheets and reuses the shared BAU. The existing project is backed up before the model upgrade; entered values including BESS efficiency are retained, and prior results require recalculation. Newly introduced size steps are 1 in the corresponding unit and must be reviewed.


Existing PV and genetic search update

Keep BAU sizes in the studied project is an explicit choice in Component sizes and is off by default. For included optimized components, selected capacities are NEW additions above the reference. Fixed and simulated capacities are FINAL installed totals: new component capacity priced is max(0, final total minus retained reference capacity). A reference diesel of 560 kW fixed at 560 kW in the project remains 560 kW and is not purchased twice. Reference retained, newly installed and total capacities are reported separately. Existing PV outage availability is specified separately for BAU and the proposed project. Existing maintenance, future replacement and residual amounts can be independent of new equipment prices. Earlier percentage estimates remain available and are retained on migration.

Genetic algorithm is a population-based search with tournament selection, crossover, per-component mutation and elite retention. Quick exploration uses population 12, 6 generations, mutation 25%, cap 60 simulated designs per solution, and stopping after 3 generations without improvement. Balanced and Thorough increase the effort; no sampled method proves a global optimum. Earlier hybrid Fast search is retained. Both budget variants have independent effort limits and share the same inputs and physical constraints.

Load calendar corrections are explicit: demand row order is retained, earlier dates and solar values are saved in project history, and solar production is cleared for a new PVGIS alignment. A year starting in October must not be silently relabelled as January.


## Multi-objective studies and comparison with BAU

In Project setup, choose Optimize sizes, then Compare trade-offs. Select two or
three distinct goals among NPV or IRR versus BAU, minimum PV + BESS LCOE,
maximize load served, or minimize operational CO2. Each goal has an information
control with its formula, units and definitions. Max NPV and Max IRR require an explicitly
configured and simulated BAU. Min CO2 requires emissions assessment and stated
emission factors.

Detailed with Complete search returns the non-dominated feasible frontier on the selected
size grid. Genetic algorithm uses NSGA-II: non-dominated rank, crowding distance,
and selection from the combined parent and offspring population. Its frontier
is approximate unless the entire grid has been checked. Fast search is a
single-objective option. Initial Pareto results show one disclosed representative
near the normalized ideal point; this only chooses the initial displayed design
and does not decide the user's preferred compromise. The currently published
main-branch interface offers the alternatives in the Dashboard. Preview a point
and apply it to simulate its complete dispatch and financial results. A separate
pull request adds default-expanded chart, main KPI cards and double-click to open
the full Energy results; those additions are not yet part of main. The alternative
points remain available.

Budget limits apply to gross initial CAPEX before grants and contributions. In
multi-objective mode they are hard constraints, not another objective or an
instruction to spend the entire amount. The comparison without a budget retains
all technical and service constraints. Reused simulations do not consume its
limit on new simulations.

Results overview reconciles NPV(project) minus NPV(BAU). Year-zero net initial
investment and each annual incremental economic flow are included with the
configured cumulative discount factors. Monetized unserved energy is identified
separately because it is not necessarily a cash payment. A fixed-size simulation
without BAU still reports project costs, but no investment benefit versus BAU.

The full Excel report includes the editable Objective selection sheet and a
Pareto sheet for each multi-objective result. Frontier metrics are snapshots of
the search: changing inputs requires a new calculation. The displayed-solution
flag is linked to the selected capacities in the Energy sheet.

## Readable dispatch Excel

In Energy, Download dispatch Excel (.xlsx) exports the selected scenario's saved
project dispatch as native numeric and date cells. It does not rerun or aggregate
the simulation. Dispatch sheets contain the main power flows and stored energy;
Details sheets retain the additional fields, with a guide defining every column.
The workbook separates economic years while preserving the original profile
calendar, uses two-decimal display formats without rounding the stored values,
and includes filters, frozen headings, blackout highlighting and landscape print
settings. Raw CSV remains available separately for data processing.

## Publishing the browser client

GitHub Pages serves the `gh-pages` branch. After **Validate Engreen** succeeds on an update to `main`, **Publish Engreen Pages** builds and checks the public release. The calculation engine runs in the browser. The PVGIS and ECB services deploy separately on Sites.
