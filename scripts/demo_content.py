"""Source text for the synthetic demo library.

Meridian Works is fictional. These documents were written for NEXUS AI and describe no
real company. Each entry: file, title, department, access, and (heading, blocks) sections,
where a block is a paragraph, a list of bullets, or a table (list of rows)."""

NOTICE = "Synthetic demo document. Meridian Works is a fictional company created for the NEXUS AI demonstration."

DOCUMENTS = [
    {
        "file": "remote-work-policy-2024.pdf", "title": "Employee Remote Work Policy 2024", "department": "People Operations", "access": "organization",
        "meta": "Policy HR-014, effective 1 January 2024. Owner: People Operations.",
        "sections": [
            ("1. Purpose and scope", [
                "This policy explains when and how employees of Meridian Works may work away from a company office. It applies to all full-time and part-time employees who have completed their probation period.",
                "Contractors and interns are not covered by this policy and must work from the office named in their agreement."]),
            ("2. Eligibility", [
                "Employees become eligible for remote work after six months of continuous service.",
                "Eligibility requires a performance rating of Meets Expectations or higher in the most recent review.",
                "Roles that depend on physical equipment, including facilities, reception and hardware laboratory roles, are not eligible."]),
            ("3. Remote work days", [
                "Eligible employees may work remotely up to two days per week.",
                "Tuesdays and Thursdays are fixed office days for all teams.",
                "Remote days do not carry over from one week to the next."]),
            ("4. Requesting approval", [
                "Employees must submit a remote work request to their line manager at least ten working days in advance.",
                "The line manager and People Operations must both approve the request in writing.",
                "Approval is valid for six months and must then be renewed."]),
            ("5. Working hours and availability", [
                "Core hours are 10:00 to 16:00 in the employee's home office time zone.",
                "Employees must respond to messages within one hour during core hours."]),
            ("6. Equipment and expenses", [
                "Meridian Works provides a laptop and one headset for remote work.",
                "Employees may claim a one-time home office allowance of 250 USD with receipts.",
                "Internet costs are not reimbursed."]),
            ("7. Security while working remotely", [
                "Remote employees must connect through the company VPN whenever they access internal systems.",
                "Company devices must not be used by family members or guests.",
                "Printing confidential documents at home is not permitted."]),
            ("8. Working from another country", [
                "Working from another country is not permitted under this policy."]),
            ("9. Ending an arrangement", [
                "Either the employee or the manager may end a remote work arrangement with fourteen days of notice.",
                "Repeated failure to follow this policy may lead to disciplinary action."]),
        ],
    },
    {
        "file": "remote-work-policy-2026.pdf", "title": "Employee Remote Work Policy 2026", "department": "People Operations", "access": "organization",
        "meta": "Policy HR-014, effective 1 February 2026. Replaces the 2024 policy. Owner: People Operations.",
        "sections": [
            ("1. Purpose and scope", [
                "This policy explains when and how employees of Meridian Works may work away from a company office. It applies to all full-time and part-time employees from their first day.",
                "Interns may work remotely with the approval of their mentor. Contractors follow the terms of their agreement."]),
            ("2. Eligibility", [
                "Employees become eligible for remote work after 30 days of continuous service.",
                "Roles that depend on physical equipment, including facilities, reception and hardware laboratory roles, are not eligible."]),
            ("3. Remote work days", [
                "Eligible employees may work remotely up to three days per week.",
                "Each team agrees on one shared office day per week and publishes it in the team calendar.",
                "Remote days do not carry over from one week to the next."]),
            ("4. Requesting approval", [
                "Employees must submit a remote work request to their line manager at least five working days in advance.",
                "Only the line manager needs to approve the request, using the People Portal.",
                "Approval is valid for twelve months and must then be renewed."]),
            ("5. Working hours and availability", [
                "Core hours are 10:00 to 15:00 in the employee's home office time zone.",
                "Employees must respond to messages within two hours during core hours.",
                "Nobody is expected to respond to messages outside their agreed working hours."]),
            ("6. Equipment and expenses", [
                "Meridian Works provides a laptop, one headset and one external monitor for remote work.",
                "Employees may claim a home office allowance of 600 USD every two years with receipts.",
                "Internet costs are reimbursed up to 40 USD per month."]),
            ("7. Security while working remotely", [
                "Remote employees must connect through the company VPN whenever they access internal systems.",
                "Company devices must not be used by family members or guests.",
                "Printing confidential documents at home is not permitted.",
                "Multi-factor authentication is required for every remote sign-in."]),
            ("8. Working from another country", [
                "Employees may work from another country for up to 20 working days per calendar year.",
                "Requests to work from another country need approval from People Operations and Legal at least 30 days before travel.",
                "Working from a country under trade sanctions is not permitted."]),
            ("9. Ending an arrangement", [
                "Either the employee or the manager may end a remote work arrangement with thirty days of notice.",
                "Repeated failure to follow this policy may lead to disciplinary action."]),
        ],
    },
    {
        "file": "information-security-guidelines.pdf", "title": "Information Security Guidelines", "department": "Security", "access": "organization",
        "meta": "Standard SEC-001, version 5.2, reviewed March 2026. Owner: Security.",
        "sections": [
            ("1. Passwords and sign-in", [
                "Passwords must be at least 14 characters long and must not be reused across systems.",
                "Employees must store passwords in the approved password manager, never in documents or messages.",
                "Multi-factor authentication is mandatory for email, source control, cloud consoles and finance systems.",
                "Security keys are required for administrators. Text-message codes are not accepted for administrator accounts."]),
            ("2. Data classification", [
                "Meridian Works uses four classification levels.",
                [["Level", "Examples", "Sharing rule"],
                 ["Public", "Marketing pages, job adverts", "May be shared with anyone"],
                 ["Internal", "Team plans, handbooks", "Employees and contractors only"],
                 ["Confidential", "Contracts, customer lists, financial forecasts", "Named teams with a business need"],
                 ["Restricted", "Customer personal data, payroll, security findings", "Named individuals, encrypted at all times"]],
                "Information without a label must be treated as Internal."]),
            ("3. Devices", [
                "All laptops must use full-disk encryption and lock automatically after five minutes without activity.",
                "Security updates must be installed within seven days of release, or within 48 hours when rated critical.",
                "Lost or stolen devices must be reported to the Service Desk within one hour of discovery."]),
            ("4. Email and phishing", [
                "Suspicious messages must be reported with the Report Phishing button and must not be forwarded to colleagues.",
                "Requests to change bank details must be confirmed by calling a known number."]),
            ("5. Access reviews", [
                "Managers review the access of their teams every quarter.",
                "Access is removed within 24 hours when an employee leaves the company.",
                "Administrator access expires after 90 days unless it is renewed."]),
            ("6. Logging and monitoring", [
                "Security audit logs are retained for 12 months.",
                "Logs must not contain passwords, access tokens or full payment card numbers."]),
            ("7. Use of AI tools", [
                "Confidential and Restricted information must not be entered into public AI services.",
                "AI-generated code must pass the same review as any other code."]),
        ],
    },
    {
        "file": "data-protection-policy.docx", "title": "Data Protection Policy", "department": "Legal", "access": "organization",
        "meta": "Policy LEG-003, effective 1 June 2025. Owner: Data Protection Officer.",
        "sections": [
            ("1. Principles", [
                "Meridian Works collects only the personal data it needs for a stated purpose.",
                "Every processing activity must have an owner and an entry in the processing register."]),
            ("2. Retention periods", [
                "Personal data must be deleted when its retention period ends.",
                [["Record type", "Retention period", "Owner"],
                 ["Customer account data", "3 years after the account closes", "Customer Success"],
                 ["Job applications", "12 months after the decision", "People Operations"],
                 ["Employee records", "7 years after employment ends", "People Operations"],
                 ["Support tickets", "24 months after closure", "Customer Success"]],
                "Security audit logs are retained for 24 months.",
                "Backups containing personal data are overwritten after 35 days."]),
            ("3. Requests from individuals", [
                "Individuals may ask to see, correct or delete their personal data.",
                "The company must answer a data subject access request within 30 days.",
                "Requests must be forwarded to privacy@meridian.example on the day they arrive."]),
            ("4. Personal data breaches", [
                "Any suspected personal data breach must be reported to the Data Protection Officer immediately.",
                "The Data Protection Officer notifies the supervisory authority within 72 hours when there is a risk to individuals.",
                "Affected individuals are informed without undue delay when the risk to them is high."]),
            ("5. Suppliers and transfers", [
                "Suppliers that handle personal data must sign a data processing agreement before receiving any data.",
                "Transfers outside the approved region need a transfer assessment approved by Legal."]),
            ("6. Privacy by design", [
                "New products that use personal data need a privacy impact assessment before development begins.",
                "Test environments must use synthetic or anonymized data."]),
        ],
    },
    {
        "file": "employee-leave-policy.docx", "title": "Employee Leave Policy", "department": "People Operations", "access": "organization",
        "meta": "Policy HR-009, effective 1 January 2025. Owner: People Operations.",
        "sections": [
            ("1. Annual leave", [
                "Full-time employees receive 25 days of paid annual leave each calendar year, in addition to public holidays.",
                "Part-time employees receive annual leave in proportion to their working hours.",
                "Up to five unused days may be carried over and must be used by 31 March of the following year.",
                "Requests for more than five consecutive days must be submitted at least 20 working days in advance."]),
            ("2. Sick leave", [
                "Employees receive up to 12 days of fully paid sick leave each calendar year.",
                "A medical certificate is required when an absence lasts more than three consecutive working days.",
                "Employees must inform their manager before 09:30 on the first day of absence."]),
            ("3. Parental leave", [
                "Primary caregivers receive 20 weeks of fully paid parental leave.",
                "Secondary caregivers receive 6 weeks of fully paid parental leave, taken within the first year.",
                "Employees returning from parental leave may work 80 percent of their hours at full pay for the first four weeks."]),
            ("4. Bereavement and emergency leave", [
                "Employees receive five days of paid leave after the death of an immediate family member.",
                "Up to three days of paid emergency leave are available each year for urgent family situations."]),
            ("5. Unpaid leave and sabbaticals", [
                "Unpaid leave of up to 30 days may be approved by the department head.",
                "After five years of service, employees may request a sabbatical of up to three months."]),
            ("6. How to request leave", [
                "All leave is requested in the People Portal.",
                "Managers respond to leave requests within three working days."]),
        ],
    },
    {
        "file": "software-engineering-handbook.pdf", "title": "Software Engineering Handbook", "department": "Engineering", "access": "department",
        "meta": "Engineering handbook, spring 2026 edition. Owner: Engineering Enablement.",
        "sections": [
            ("1. Branches and commits", [
                "All work happens on short-lived branches created from main.",
                "Branches should be merged within three working days to avoid difficult conflicts."]),
            ("2. Code review", [
                "Every pull request needs at least one approving review from a code owner.",
                "Changes to authentication, payments or data deletion need two approving reviews, including one from Security.",
                "Reviewers respond to a pull request within one working day.",
                "Pull requests should contain fewer than 400 changed lines."]),
            ("3. Testing", [
                "New code must keep line coverage of the changed files at 80 percent or higher.",
                "Tests that fail intermittently must be fixed or removed within five working days.",
                "End-to-end tests run on every merge to main."]),
            ("4. Deploying to production", [
                "Production deployments run from Monday to Thursday between 09:00 and 16:00.",
                "To deploy a service, first confirm that the continuous integration pipeline has passed on main.",
                "Next, announce the deployment in the deployments channel and start the release from the deployment console.",
                "Each release goes to 5 percent of traffic for 30 minutes, then to 50 percent, and then to all traffic.",
                "If the error rate rises above 1 percent during rollout, roll back immediately using the Revert button in the deployment console."]),
            ("5. Service standards", [
                [["Tier", "Availability target", "On-call cover", "Recovery time objective"],
                 ["Tier 1", "99.95 percent", "24 hours, 7 days", "1 hour"],
                 ["Tier 2", "99.9 percent", "Working hours and weekends", "4 hours"],
                 ["Tier 3", "99 percent", "Working hours", "2 working days"]],
                "Every service must have an owner, a runbook and a dashboard before it reaches production."]),
            ("6. Dependencies", [
                "Dependencies with a critical vulnerability must be upgraded within 48 hours.",
                "Libraries under the AGPL license may not be used without approval from Legal."]),
        ],
    },
    {
        "file": "it-incident-response-manual.pdf", "title": "IT Incident Response Manual", "department": "Security", "access": "organization",
        "meta": "Manual SEC-007, version 3.1, January 2026. Owner: Security.",
        "sections": [
            ("1. Severity levels", [
                [["Severity", "Definition", "Acknowledge within", "Update frequency"],
                 ["SEV-1", "Customer data exposed or a Tier 1 service unavailable", "15 minutes", "Every 30 minutes"],
                 ["SEV-2", "Major feature degraded with no workaround", "30 minutes", "Every 60 minutes"],
                 ["SEV-3", "Minor feature degraded or a workaround exists", "4 hours", "Daily"],
                 ["SEV-4", "Cosmetic issue or question", "2 working days", "On resolution"]],
                "When the severity is unclear, choose the higher level and lower it later."]),
            ("2. Roles", [
                "The Incident Commander leads the response and makes all final decisions.",
                "The Communications Lead writes updates for customers and employees.",
                "The Operations Lead directs the technical work and is the only person who changes production during an incident."]),
            ("3. Response steps", [
                "First, declare the incident with the /incident command, which opens a dedicated channel.",
                "Second, contain the problem by isolating affected systems or rolling back the latest change.",
                "Third, preserve evidence by taking snapshots before any system is rebuilt.",
                "Fourth, remove the cause and restore service from a known good state.",
                "Finally, monitor the restored service for at least two hours before closing the incident."]),
            ("4. Security incidents", [
                "The on-call security engineer must be paged for any suspected compromise.",
                "Compromised credentials must be revoked within 15 minutes of confirmation.",
                "Employees must not contact the attacker or pay a ransom."]),
            ("5. Escalation", [
                "The Chief Information Security Officer is informed of every SEV-1 incident within 30 minutes.",
                "Legal is informed immediately when personal data may be involved."]),
            ("6. Post-incident review", [
                "A blameless post-incident review is held within five working days of every SEV-1 and SEV-2 incident.",
                "Corrective actions need an owner and a due date, and are tracked until they are complete."]),
        ],
    },
    {
        "file": "enterprise-compliance-report-2025.pdf", "title": "Enterprise Compliance Report 2025", "department": "Legal", "access": "department",
        "meta": "Annual compliance report for the 2025 financial year, issued 15 January 2026. Owner: Compliance Office.",
        "sections": [
            ("1. Summary", [
                "The Compliance Office tested 128 controls in 2025. Of these, 117 operated effectively, 8 needed improvement and 3 failed.",
                "The overall control effectiveness rate rose from 86 percent in 2024 to 91 percent in 2025."]),
            ("2. Results by area", [
                [["Area", "Controls tested", "Effective", "Needs improvement", "Failed"],
                 ["Access management", "34", "30", "3", "1"],
                 ["Data protection", "29", "26", "2", "1"],
                 ["Change management", "25", "25", "0", "0"],
                 ["Supplier management", "22", "19", "2", "1"],
                 ["Business continuity", "18", "17", "1", "0"]]]),
            ("3. Failed controls", [
                "Quarterly access reviews were not completed on time for two finance systems.",
                "Eleven support tickets containing personal data were kept beyond the retention period.",
                "Four suppliers received personal data before signing a data processing agreement."]),
            ("4. Training", [
                "Annual security training was completed by 96 percent of employees against a target of 98 percent.",
                "The phishing simulation failure rate fell from 9 percent to 4 percent."]),
            ("5. Compliance requirements for 2026", [
                "From 1 April 2026, every supplier with access to Restricted data must provide an independent security report each year.",
                "From 1 July 2026, access reviews for finance systems must be completed every month instead of every quarter.",
                "All departments must confirm their processing register entries by 30 September 2026."]),
            ("6. Audit findings and actions", [
                "The external auditor raised two medium findings and no high findings.",
                "Both findings are due to be closed by 31 May 2026."]),
        ],
    },
    {
        "file": "supplier-risk-register.csv", "title": "Supplier Risk Register", "department": "Legal", "access": "department", "meta": "", "table": [
            ["Supplier", "Service", "Data classification", "Risk rating", "Data processing agreement", "Next review"],
            ["Northwind Hosting (fictional)", "Cloud hosting", "Restricted", "Medium", "Signed", "2026-05-10"],
            ["Blue Quill Payroll (fictional)", "Payroll processing", "Restricted", "High", "Signed", "2026-03-01"],
            ["Tern Analytics (fictional)", "Product analytics", "Confidential", "Medium", "Signed", "2026-08-20"],
            ["Orchard Print (fictional)", "Printed materials", "Internal", "Low", "Not required", "2027-01-15"],
            ["Kestrel Support (fictional)", "Customer support staffing", "Restricted", "High", "Pending", "2026-02-12"],
            ["Synthetic demo data", "Fictional suppliers for the NEXUS AI demonstration", "Public", "Low", "Not required", "2026-12-31"],
        ],
    },
    {
        "file": "it-equipment-catalogue.xlsx", "title": "IT Equipment Catalogue", "department": "Engineering", "access": "organization", "meta": "", "sheets": {
            "Laptops": [
                ["Model", "Intended for", "Memory", "Replacement cycle", "Approval"],
                ["Standard 14", "General office work", "16 GB", "4 years", "Line manager"],
                ["Developer 16", "Engineering and data roles", "32 GB", "3 years", "Line manager"],
                ["Workstation 17", "Machine learning and design", "64 GB", "3 years", "Department head"]],
            "Accessories": [
                ["Item", "Limit per employee", "Approval"],
                ["External monitor", "2", "None"],
                ["Headset", "1", "None"],
                ["Standing desk", "1", "Line manager"],
                ["Security key", "2", "Security"]],
            "About": [["Notice"], [NOTICE]],
        },
    },
]
