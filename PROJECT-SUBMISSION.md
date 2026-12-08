# BizOne ERP Project Submission

## 1. Project Information

| Item | Details |
| --- | --- |
| Project name | BizOne ERP and Business Management System |
| Project type | Full-stack multi-company business application |
| Project structure | npm workspace monorepo |
| Frontend | React, Vite, TypeScript, Tailwind CSS |
| Backend | Node.js, Express 5, TypeScript |
| Database | PostgreSQL, Drizzle ORM |
| Authentication | Session-based authentication, bcrypt password hashing |
| AI/Voice module | OpenAI-compatible integration, speech-to-text, text-to-speech, and speaker recognition |

## 2. Project Objective

BizOne is a business management system designed to manage company operations from one application. It supports multiple companies, role-based access, sales and purchase documents, inventory, accounting, payroll, manpower, assets, customer/vendor management, tax reporting, document PDF generation, backup and restore, and an AI voice assistant named Veda.

The system is designed for Singapore and India business workflows, including GST/tax handling and Singapore payroll and statutory reporting.

## 3. Main Modules Implemented

### 3.1 Authentication and Administration

- User registration and login
- Secure password hashing
- Session-based authentication
- Company selection for users assigned to multiple companies
- Super administrator portal
- Admin and user role management
- Module-level and action-level permissions
- Company and module access assignment
- Password reset functionality
- Audit log for system activities
- Maintenance and system health controls

### 3.2 Company and Directory Management

- Multi-company support
- Company profiles and company logos
- Customer directory
- Vendor directory
- Sales person directory
- Address book
- Organization and site management
- Customer/vendor GST and contact information

### 3.3 Sales and Purchasing

- Quotations
- Sales orders
- Proforma invoices
- Tax invoices
- Credit notes
- Debit notes
- Delivery orders
- Purchase quotations
- Purchase orders
- Vendor proforma invoices
- Vendor invoices
- Point-of-sale transactions
- Sales reports and daily closing reports

Each document module includes list, create, edit, view, status, search/filter, PDF, print, and email capabilities where applicable.

### 3.4 Inventory and Warehouse Management

- Stock item master
- Stock quantity and item configuration
- Goods receipt notes
- Stock transfers
- Warehouses and storage locations
- Serial number tracking
- Batch and expiry tracking
- Inventory transaction history
- Stock reports
- Negative stock controls
- Low-stock warnings
- Bill of materials
- Multi-price-level support
- Stock-item import

### 3.5 Accounting and Financial Management

- Chart of accounts
- Journal entries and journal lines
- Income and expense recording
- Accounts receivable aging
- Accounts payable aging
- AR collections and AP payments
- Customer and vendor statements
- Profit and loss report
- Balance sheet
- Trial balance
- Cash-flow statement
- General ledger
- Bank reconciliation
- Financial year management
- Accounting backups and restore operations
- Income tax and withholding-tax records
- Singapore GST F5 and GST F7
- GST IAF and GST IO listing
- ECI and Form CS-related workflows
- Voucher management
- Credit and debit note accounting

### 3.6 Payroll and Human Resources

- Employee management
- Employee documents
- Payroll configuration
- Payroll processing
- IR8A reporting
- Employer AIS submissions
- Payroll and statutory reports
- Asset, license, and employee-related operations

### 3.7 Asset and Operations Management

- Fixed asset registration
- Asset purchase and valuation
- Asset depreciation
- Asset disposal
- Asset disposal reports
- License tracking
- Worksites
- Projects and organization sites
- Manpower timesheets
- Customer and supplier deployments
- Timesheet reports

### 3.8 Manpower and Worksite Operations

- Customer timesheets
- Supplier timesheets
- Deployment management
- Supplier quotations and purchase orders
- Customer quotations and sales orders
- Tax invoices linked to manpower workflows
- Timesheet acknowledgements

### 3.9 Report Designer

- Custom invoice report templates
- System default template
- Company-specific active templates
- Drag, resize, move, save, duplicate, reset, preview, and print design features
- Text, field, image, table, line, rectangle, date, and page-number elements
- Live company and invoice data in previews
- Template permissions and audit logging
- PDF and print generation

### 3.10 AI Assistant: Veda

- AI chat interface
- Text and voice interaction
- Speech-to-text integration
- Text-to-speech audio playback
- Wake-word and voice-control workflows
- Voice identity enrolment and speaker verification
- Guided form filling
- Guided document and employee operations
- Page navigation assistance
- Voice-screen synchronization
- Conversation history
- Assistant metrics and evaluation reports
- Browser and form interaction support
- Separate AI assistant database

The voice service uses CPU-based SpeechBrain ECAPA-TDNN speaker recognition and keeps voice samples and voiceprints as part of the assistant database design.

### 3.11 PDF, Email, and Document Output

- Professional PDF generation
- Invoice, quotation, purchase order, delivery order, report, payroll, and voucher PDFs
- PDF preview and download
- Rich text in PDF item descriptions
- Email sending with PDF attachments
- SMTP configuration from application settings
- Configurable running document numbers
- Company-specific document prefixes and counters
- Multi-currency and GST calculations

### 3.12 Backup and Recovery

- Accounting database backups
- Accounting backup restore operations
- Full PostgreSQL system backups
- Tenant/system backup management
- Backup scheduling
- Windows backup agent scripts
- Tenant isolation and migration scripts
- Database repair and data synchronization utilities

## 4. Technical Components

### Frontend

- `artifacts/po-app`
- React 19
- Vite 7
- Wouter routing
- TanStack React Query
- React Hook Form
- Zod validation
- Radix UI components
- Tailwind CSS
- jsPDF and PDF.js
- XLSX and Excel import/export support
- Recharts
- Tiptap rich-text editor
- Leaflet and OneMap features

### Backend

- `artifacts/api-server`
- Express 5 REST API
- TypeScript
- PostgreSQL using `pg`
- Drizzle ORM
- Express sessions
- Bcrypt authentication
- Multer file uploads
- Nodemailer SMTP
- Puppeteer and Chromium PDF rendering
- PDF parsing
- Archiver for backup files
- Pino logging

### Shared Libraries

- `lib/db` - database schema and Drizzle configuration
- `lib/api-spec` - OpenAPI specification
- `lib/api-client-react` - generated React API client
- `lib/api-zod` - generated Zod schemas
- `lib/gst-sg` - Singapore GST and tax calculations
- `lib/integrations-openai-ai-server` - server-side AI integrations
- `lib/integrations-openai-ai-react` - React-side AI and audio integrations

### Additional Services

- `speaker-service` - Python voice-speaker recognition service
- `scripts` - development, migration, backup, audit, and deployment scripts
- `db-scripts` - database schema and knowledge-transfer scripts
- `artifacts/po-app/dist` - built frontend output
- `artifacts/api-server/dist` - built backend output

## 5. Database and Data Design

The application uses PostgreSQL with company-level tenant isolation.

Major data areas include:

- Users, login credentials, roles, permissions, and company assignments
- Companies and settings
- Customers and vendors
- Stock items, stock movements, serial numbers, warehouses, and inventory
- Quotations, sales orders, invoices, credit notes, debit notes, and delivery orders
- Purchase quotations, purchase orders, vendor proformas, vendor invoices, and payments
- Accounts, journal entries, journal lines, vouchers, expenses, income, and financial years
- Projects, worksites, organizations, and manpower timesheets
- Assets, licenses, employees, and payroll
- Report definitions, report fields, and report templates
- Conversations, messages, audit logs, and AI assistant data
- Tax filings, withholding-tax records, accounting backups, and system backups

Database migrations and repair scripts are maintained to support schema changes and tenant-specific deployments.

## 6. Security and Access Control

- Password encryption using bcrypt
- Server-side session authentication
- Per-company active session selection
- Module permissions
- Action-level permissions
- Admin-only settings and administration actions
- Invoice, purchase, and document visibility controls
- Private-document access for document creators and administrators
- Audit logging
- Tenant-scoped database queries
- File upload handling
- Environment variables for database, email, API, and service configuration

Important: before submission or public upload, remove real credentials and secret values from all `.env` files, replace them with placeholders or `.env.example`, and rotate any keys/passwords that have already been committed or shared.

## 7. Key Development Work Completed

- Built a full npm workspace monorepo
- Developed reusable React pages and UI components
- Implemented protected routes and module permissions
- Implemented multi-company login and company switching
- Created business CRUD workflows for major ERP modules
- Added PostgreSQL schema, migrations, tenant isolation, and seed logic
- Integrated GST calculations and Singapore/India tax behavior
- Added PDF preview, download, print, and email workflows
- Built configurable report templates
- Added accounting, inventory, payroll, asset, and manpower modules
- Implemented backup, restore, and repair utilities
- Integrated Veda AI chat and voice workflows
- Added speaker recognition and voice lock support
- Added Windows setup and scheduled-backup scripts
- Added automated and manual test/evaluation reports for AI and document workflows

## 8. Setup and Run

### Prerequisites

- Node.js 24
- npm
- PostgreSQL
- Python 3.10 or compatible Python for the voice service
- Optional SMTP account for email delivery

### Install

```sh
npm install
```

### Run the complete application

```sh
npm run dev
```

### Run frontend, backend, or libraries separately

```sh
npm run build:frontend
npm run build:backend
npm run typecheck
npm run build
```

### Voice service

Follow `speaker-service/README.md` to create the Python environment and install SpeechBrain dependencies.

## 9. Testing and Validation

Available validation includes:

- TypeScript library and application type checks
- Frontend and backend builds
- API report field tests
- Database migration and schema validation scripts
- Tenant isolation scripts
- Backup and restore scripts
- Development proxy tests
- Veda voice, form, and assistant evaluation reports
- Live assistant evaluation scripts

The submission can include screenshots of successful login, dashboard, document creation, PDF preview, inventory, accounting, report designer, AI assistant, and voice features.

## 10. Submission Checklist

Before submitting the project, include:

- [ ] This project submission document
- [ ] Project title and student/developer details
- [ ] Abstract and problem statement
- [ ] Objectives and scope
- [ ] Software and hardware requirements
- [ ] System architecture diagram
- [ ] Database schema/ER diagram
- [ ] UML or flow diagrams
- [ ] Module/function list
- [ ] Screen screenshots
- [ ] Installation and execution steps
- [ ] Test cases and test results
- [ ] Complete source code
- [ ] API documentation or OpenAPI specification
- [ ] Database setup/migration instructions
- [ ] Known limitations and future enhancements
- [ ] GitHub repository link
- [ ] Live demo link, if available
- [ ] Final project report

## 11. Recommended Future Enhancements

- Mobile application
- Cloud deployment with managed secrets
- Multi-language interface
- Advanced business analytics dashboard
- Barcode and QR scanning
- Additional e-invoice integrations
- Role templates and organization hierarchy
- Improved automated test coverage
- Redis or distributed session storage
- Container-based Docker deployment
- Continuous integration and continuous deployment
- Real-time notifications
- API rate limiting and stronger audit policies
