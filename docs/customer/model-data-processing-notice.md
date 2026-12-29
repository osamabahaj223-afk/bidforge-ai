# Model and data processing notice (template)

> **Requires Authorized Review.** Template for counsel to adapt. It describes product behaviour; it is not
> a contract term.

- **Default: no model.** Requirement extraction is rule-based and drafts are assembled from templates.
  Your content is not sent to any model.
- **Local model (optional).** If your operator runs a model server inside the deployment and your
  administrator selects it, technical sections are drafted by that model. Content stays within the
  deployment.
- **External provider (optional).** Only if your operator enables it and your administrator consents by
  ticking the box under a notice that the text leaves Saudi Arabia (recorded with the time and notice
  version). With Data location set to **Saudi Arabia only**, no external provider is used.
  For each technical section drafted, the bid title, customer name, the section's requirements with your
  responses, and matching approved knowledge text are sent over HTTPS to the provider.
  Provider, processing region, retention and training terms:
  `[OWNER TO PROVIDE: external AI provider, region and contractual terms]`.
- **Never sent to a model:** prices, rates, margins, commercial sections, user accounts.
- **The product does not train models** on your content. What an external provider does with content it
  receives is governed by your agreement with that provider.
- **Checks on model output.** Text that cites evidence you do not hold, or that contains prices, is
  discarded and the template draft is used instead. Statements without evidence are marked
  `[NEEDS CONFIRMATION]`. These checks do not confirm that a cited source truly supports a statement.
- **Human review is required.** Nothing can be exported as final without four named approvals.
- **Stopping it.** Your administrator can switch drafting off for the workspace at any time.
