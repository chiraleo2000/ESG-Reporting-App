# 📖 User Guide

Complete guide for using the ESG Reporting Application.

---

## Table of Contents

1. [Getting Started](#getting-started)
2. [Dashboard](#dashboard)
3. [Projects](#projects)
4. [Activities](#activities)
5. [Calculations](#calculations)
6. [Analytics](#analytics)
7. [Reports](#reports)
8. [Emission Factors](#emission-factors)
9. [Tools](#tools)
10. [Settings](#settings)

---

## Getting Started

### Logging In

1. Navigate to `http://localhost:2048`
2. Enter your email and password
3. Click **Sign In**

### Demo Accounts

| Email | Password | Role |
|-------|----------|------|
| admin@esgdemo.com | Demo@123 | Owner (Full admin) |
| director@esgdemo.com | Demo@123 | Director (Sign reports) |
| auditor@esgdemo.com | Demo@123 | Auditor (Verify & sign) |
| editor@esgdemo.com | Demo@123 | Editor (Create & edit) |
| viewer@esgdemo.com | Demo@123 | Viewer (Read only) |

### User Roles

| Role | Permissions |
|------|-------------|
| **Owner** | Full access, user management, project deletion, digital signatures |
| **Director** | Create/edit projects, sign reports, manage members |
| **Auditor** | View data, add audit comments, verify & sign reports |
| **Editor** | Create/edit projects, activities, generate reports |
| **Viewer** | Read-only access to all data |

---

## Dashboard

The Dashboard provides an overview of your organization's emissions:

### Key Metrics
- **Total Emissions** - Sum of all CO₂e across projects
- **Scope 1** - Direct emissions (fuel, refrigerants)
- **Scope 2** - Indirect energy (electricity, heat)
- **Scope 3** - Value chain (travel, procurement)

### Charts
- **Scope Distribution** - Pie chart showing emission breakdown
- **Monthly Trend** - Bar chart of emissions over time
- **Project Comparison** - Compare emissions across projects

### Quick Actions
- Create new project
- Add activity
- Generate report

---

## Projects

Projects are containers for organizing emission activities by facility, year, or reporting requirement.

### Creating a Project

1. Go to **Projects** → **Create Project**
2. Fill in required fields:
   - **Name** - Descriptive project name
   - **Organization** - Company name
   - **Industry** - Select industry sector
   - **Country/Location** - Geographic scope
   - **Baseline Year** - Reference year for comparisons
   - **Reporting Year** - Year being reported
   - **Standards** - Select applicable standards (EU CBAM, GHG Protocol, etc.)

### Project Details

Each project shows:
- Total emissions by scope
- Activity list
- Team members
- Compliance status

### Project Members

Add team members with specific roles:
- **Owner** - Full project control
- **Editor** - Add/edit activities
- **Viewer** - Read-only access

---

## Activities

Activities are individual emission sources tracked within projects.

### Activity Types

#### Scope 1 - Direct Emissions
| Type | Examples | Units |
|------|----------|-------|
| Stationary Combustion | Boilers, furnaces, generators | liters, m³, kg |
| Mobile Combustion | Fleet vehicles, forklifts | liters, km |
| Fugitive Emissions | Refrigerant leaks, SF6 | kg |
| Process Emissions | Chemical reactions | tonnes |

#### Scope 2 - Indirect Energy
| Type | Examples | Units |
|------|----------|-------|
| Purchased Electricity | Grid power | kWh, MWh |
| Purchased Heat/Steam | District heating | MWh, GJ |
| Purchased Cooling | Chilled water | MWh |

#### Scope 3 - Value Chain
| Category | Examples | Units |
|----------|----------|-------|
| Purchased Goods | Materials, supplies | tonnes, USD |
| Business Travel | Flights, hotels | km, trips |
| Employee Commuting | Staff transport | km |
| Upstream Transport | Inbound logistics | tonne-km |
| Downstream Transport | Product delivery | tonne-km |
| Waste | Disposal, recycling | tonnes |

### Adding an Activity

1. Go to **Activities** → **Add Activity**
2. Select project
3. Choose scope and activity type
4. Enter:
   - Activity name
   - Quantity
   - Unit
   - Data source
   - Evidence (optional file attachment)
5. Click **Save**

Emissions are calculated automatically using built-in emission factors.

---

## Calculations

The Calculations page provides detailed GHG emission calculations.

### Calculator Tab

Perform single calculations with full formula display:

1. Select **Calculation Method**:
   - Scope 1 - Stationary Combustion
   - Scope 1 - Mobile Combustion
   - Scope 2 - Location Based
   - Scope 2 - Market Based
   - Scope 3 - Transport
   - Scope 3 - Purchased Goods

2. Enter **Input Parameters** (varies by method)

3. Click **Calculate**

4. View results with:
   - Formula used
   - Input values
   - Emission factors applied
   - Final CO₂e result

### Batch Calculate Tab

Calculate emissions for multiple activities:

1. Select project
2. Review activities list
3. Click **Calculate All**
4. View batch results

### History Tab

View past calculations with:
- Date/time
- Method used
- Input parameters
- Results
- Expandable details

### Custom Emission Factors

Add organization-specific factors:

1. Go to **Custom Factors** section
2. Click **Add Factor**
3. Enter:
   - Factor name
   - Value (kg CO₂e per unit)
   - Unit
   - Source reference
4. Save

Use custom factors in calculations by selecting "Custom Factor" as the source.

---

## Analytics

The Analytics page provides insights into your emission data.

### Overview Tab

- **Scope Distribution** - Visual breakdown of Scope 1, 2, 3
- **Top Emission Sources** - Highest contributing activities
- **Reduction Targets** - Progress toward goals

### Trends Tab

- **Monthly Emissions** - Bar chart by month
- **Year-over-Year Comparison** - Change vs. previous year
- **Seasonal Patterns** - Identify high/low periods

### Benchmarks Tab

- **Industry Comparison** - How you compare to sector average
- **Percentile Ranking** - Your position (e.g., 72nd percentile)
- **Improvement Opportunities** - Gap analysis

### AI Insights Tab

Rule-based recommendations from the current charts:
- **High Priority** - Critical emission reduction opportunities
- **Medium Priority** - Efficiency improvements
- **Low Priority** - Long-term optimization

Each insight includes:
- Description
- Estimated impact
- Confidence score
- Implementation difficulty

### Grounded trend and data analysis

Select a single project, open **AI Insights**, then:

1. Click **Analyze trends** to review emissions over time, scopes, and categories
2. Click **Analyze data quality** to inspect missing factors, outliers, and gaps

Results include the official calculated total. If no LLM provider is configured, the page shows a **Non-LLM summary** built from stored project data.

---

## ESG Goals

Track sustainability targets and measure progress toward emission reduction commitments.

### Creating a Goal

1. Navigate to the **ESG Goals** page from the sidebar
2. Click **Create Goal**
3. Fill in the form:
   - **Name** — e.g., "Reduce Scope 1 by 30%"
   - **Category** — emission_reduction, energy_efficiency, renewable_energy, waste_reduction, water_conservation, other
   - **Target Type** — absolute or percentage
   - **Target Value** — The target reduction number
   - **Baseline Value** — Starting measurement
   - **Scope** — scope1, scope2, scope3, or all
   - **Standard** — Link to a reporting standard (EU CBAM, K-ESG, etc.)
   - **Priority** — low, medium, high, critical
   - **Start/Target Date** — Timeline for achievement

### Goal Status Workflow

`not_started` → `in_progress` → `completed` / `cancelled`

### Updating Progress

- Click a goal to open details
- Click **Update Progress** to set the current value
- Progress percentage is calculated automatically
- Add notes for audit trail

### Goal Summary Dashboard

The summary view shows:
- Total goals by status (pie chart)
- Average progress across all goals
- Goals by category breakdown
- Upcoming deadlines

---

## Reports

Generate compliance reports for stakeholders and regulators.

### Report Types

| Type | Description | Standards |
|------|-------------|-----------|
| **GHG Inventory** | Complete emission inventory | GHG Protocol |
| **CBAM Report** | EU Carbon Border Adjustment | EU CBAM |
| **Annual Disclosure** | Yearly ESG summary | Multiple |
| **Custom Report** | Configurable report | Any |

### Custom narrative report

On the Reports page, use **Custom narrative report** to draft advisory wording from a project's official calculated metrics:

1. Select the project
2. Choose tone (executive, auditor, operations, technical)
3. Set language and optional wording instructions
4. Choose markdown, text, JSON, CSV, PDF, or Excel
5. Generate and download the narrative

This flow does not sign or submit a report. Existing compliance report exports are unchanged.

### Generating a Report

1. Go to **Reports** → **Generate Report**
2. Select:
   - Project(s)
   - Report type
   - Date range
   - Format (PDF, Excel, CSV)
3. Configure options:
   - Include charts
   - Add executive summary
   - Detailed calculations
4. Click **Generate**

### Report Contents

- Executive summary
- Methodology description
- Emission inventory (Scope 1, 2, 3)
- Year-over-year comparison
- Verification statement (if applicable)
- Data tables
- Supporting evidence

---

## Emission Factors

View and manage emission factors used in calculations.

### Fuel Factors Tab

Built-in factors for:
- Natural Gas
- Diesel
- Gasoline/Petrol
- LPG
- Coal
- Biomass

Source: IPCC 2006 Guidelines

### Grid Factors Tab

Electricity emission factors by country:
- Location-based factors (grid average)
- Market-based factors (supplier-specific)

Updated annually from official sources:
- EGAT (Thailand)
- EMA (Singapore)
- DEFRA (UK)
- EPA (USA)
- Others

### Custom Factors Tab

Your organization's custom factors:
- Add new factors
- Edit existing
- Import from file
- Export for sharing

---

## Tools

### Signatures

Digital document signing workflow:
1. Upload document
2. Request signatures from team members
3. Track signature status
4. View completed documents

### Audit Log

Complete activity tracking:
- User actions (login, data changes)
- System events
- Filter by date, user, action type
- Export for compliance

### Data Import

Bulk upload data:
1. Download template (CSV/Excel)
2. Fill in data
3. Upload file
4. Review and confirm
5. Data is validated and imported

Supports:
- Activities
- Emission factors
- Project data

### Data Export

Export your data:
- JSON (full backup)
- CSV (spreadsheet compatible)
- Excel (formatted workbook)
- PDF (printable reports)

### AI Assistant

The AI Assistant chats against the configured LLM provider. Select a project to ground answers in that project's calculated totals.

You can also:
- Analyze trends and data quality for the selected project
- Generate a custom narrative report with tone, language, wording, and format

If an administrator has not configured a provider, the assistant still returns a labeled non-LLM summary when a project is selected. Configure the provider in **Settings → Administration → AI model**.

Example questions:
- "What is Scope 3 Category 4?"
- "Summarize emissions trends for the selected project."
- "Which activities are missing emission factors?"

---

## Settings

### Profile

Update your information:
- Name
- Email
- Organization
- Password

### Notifications

Configure alerts:
- Email notifications
- In-app notifications
- Report reminders
- Audit alerts

### Data & Export

Data management options:
- **Clear Demo Data** - Remove sample data
- **Load Demo Data** - Restore sample data
- **Export All** - Download complete backup
- **Storage Usage** - View data size

### Appearance

Customize the interface:
- Theme (Light/Dark)
- Language
- Date format
- Number format

---

## Demo Tutorial

Step-by-step walkthrough for new users:

### 1. Login
- Use `admin@esgdemo.com` / `Demo@123`

### 2. Explore Dashboard
- View total emissions
- Check scope breakdown

### 3. Browse Projects
- Open "Manufacturing Plant 2025"
- Review activities

### 4. Add an Activity
- Click "Add Activity"
- Select Scope 1 - Diesel Generator
- Enter 1000 liters
- Save

### 5. Calculate Emissions
- Go to Calculations
- Select "Scope 1 - Stationary Combustion"
- Enter same values
- View formula and result

### 6. View Analytics
- Check emission trends
- Review AI insights

### 7. Generate Report
- Create GHG Inventory report
- Download PDF

---

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl + K` | Quick search |
| `Ctrl + N` | New activity |
| `Ctrl + P` | New project |
| `Ctrl + R` | Generate report |
| `?` | Show shortcuts |

---

## Troubleshooting

### Data Not Loading

1. Check internet connection
2. Refresh the page
3. Clear browser cache
4. Try another browser

### Calculation Errors

1. Verify input values
2. Check unit compatibility
3. Ensure emission factor exists

### Export Fails

1. Check data size
2. Try smaller date range
3. Use different format

### Need Help?

- Check documentation
- Contact support
- Report issue on GitHub

---

## 🧪 Running & Verifying the Application

### Running Tests

The application has **864 automated tests** (822 backend + 42 frontend) with **95.82% code coverage** ensuring all features work correctly.

```bash
# Verify backend (822 tests)
cd backend && npx jest --forceExit

# Verify frontend (42 tests)
cd frontend && npx vitest run

# Full coverage report
cd backend && npx jest --forceExit --coverage
```

### Demo Walkthrough Checklist

Use this checklist to verify all features are working:

- [ ] **Authentication** — Login with `admin@esgdemo.com` / `Demo@123`
- [ ] **Dashboard** — View total emissions, scope distribution, charts
- [ ] **Projects** — Browse 3 demo projects, view details and members
- [ ] **Activities** — View 30+ activities across all scopes
- [ ] **Calculations** — Run Scope 1/2/3 calculations, view formula display
- [ ] **Analytics** — Check trends, benchmarks, AI insights
- [ ] **Reports** — Generate GHG Inventory, download PDF/Excel
- [ ] **ESG Goals** — Create and track sustainability targets
- [ ] **Emission Factors** — Browse fuel, grid, and custom factors
- [ ] **Standards** — Check EU CBAM, UK CBAM, China, K-ESG, MAFF, Thai compliance
- [ ] **Signatures** — Create and verify digital signatures
- [ ] **Audit Log** — View system activity tracking
- [ ] **Tools** — Import/export data, AI assistant
- [ ] **Settings** — Update profile, manage preferences
- [ ] **Role-Based Access** — Login as different roles to verify permissions

### What Each Test Suite Verifies

| Area | Tests | Verified Functionality |
|------|-------|----------------------|
| Auth | ~76 | Login, register, JWT tokens, role-based access, password management |
| Projects | ~50 | CRUD, team members, compliance status, filtering |
| Activities | ~40 | Create/update/delete, bulk operations, file evidence |
| Calculations | ~55 | All scope 1/2/3 methods, batch calculations, comparisons |
| Reports | ~65 | All 6 standards, PDF/Excel generation, batch reports, signing |
| ESG Goals | ~30 | Goal CRUD, progress tracking, summary dashboard |
| Emission Factors | ~42 | Search, categories, custom factors, CRUD operations |
| Services | ~170 | GHG calculations, AI embeddings, SERP API, report generation |
| Middleware | ~91 | Auth verification, request validation, error handling |
| Config | ~45 | Database connections, Redis cache, environment setup |
| Utilities | ~77 | Pagination, formatting, hashing, date functions |
| Frontend Pages | ~42 | All 15 pages render correctly with proper content |

> For detailed test commands and writing new tests, see [DEVELOPER-SETUP.md](DEVELOPER-SETUP.md).

---

*Last updated: January 2026*
