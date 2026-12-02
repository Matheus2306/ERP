using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class PilotCorrectionsReturnsAndOpening : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_origin",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_purchases_status",
                table: "purchases");

            migrationBuilder.DropIndex(
                name: "IX_cash_movements_SaleId_Kind",
                table: "cash_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_cash_movements_origin",
                table: "cash_movements");

            migrationBuilder.AddColumn<Guid>(
                name: "ReturnId",
                table: "stock_movements",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "CorrectedAt",
                table: "purchases",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "CorrectedById",
                table: "purchases",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CorrectionReason",
                table: "purchases",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "VoidedAt",
                table: "payables",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ReturnId",
                table: "cash_movements",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "opening_loads",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Origin = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    OriginKey = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    CutoffDate = table.Column<DateOnly>(type: "date", nullable: false),
                    ContentHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_opening_loads", x => x.Id);
                    table.ForeignKey(
                        name: "FK_opening_loads_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "sale_returns",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    SaleId = table.Column<Guid>(type: "uuid", nullable: false),
                    Reason = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    RefundMovementId = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_sale_returns", x => x.Id);
                    table.CheckConstraint("ck_sale_returns_amount", " \"Amount\" >= 0 AND (\"RefundMovementId\" IS NULL OR \"Amount\" > 0) ");
                    table.ForeignKey(
                        name: "FK_sale_returns_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_sale_returns_financial_movements_RefundMovementId",
                        column: x => x.RefundMovementId,
                        principalTable: "financial_movements",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_sale_returns_sales_SaleId",
                        column: x => x.SaleId,
                        principalTable: "sales",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "supplier_credits",
                columns: table => new
                {
                    PurchaseId = table.Column<Guid>(type: "uuid", nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_supplier_credits", x => x.PurchaseId);
                    table.CheckConstraint("ck_supplier_credits_amount", " \"Amount\" > 0 ");
                    table.ForeignKey(
                        name: "FK_supplier_credits_purchases_PurchaseId",
                        column: x => x.PurchaseId,
                        principalTable: "purchases",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "opening_payable_rows",
                columns: table => new
                {
                    PayableId = table.Column<Guid>(type: "uuid", nullable: false),
                    LoadId = table.Column<Guid>(type: "uuid", nullable: false),
                    SupplierCode = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_opening_payable_rows", x => x.PayableId);
                    table.ForeignKey(
                        name: "FK_opening_payable_rows_opening_loads_LoadId",
                        column: x => x.LoadId,
                        principalTable: "opening_loads",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_opening_payable_rows_payables_PayableId",
                        column: x => x.PayableId,
                        principalTable: "payables",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "opening_receivables",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    LoadId = table.Column<Guid>(type: "uuid", nullable: false),
                    CustomerId = table.Column<Guid>(type: "uuid", nullable: false),
                    CustomerCode = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    Reference = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    DueDate = table.Column<DateOnly>(type: "date", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_opening_receivables", x => x.Id);
                    table.CheckConstraint("ck_opening_receivables_amount", " \"Amount\" > 0 ");
                    table.ForeignKey(
                        name: "FK_opening_receivables_customers_CustomerId",
                        column: x => x.CustomerId,
                        principalTable: "customers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_opening_receivables_opening_loads_LoadId",
                        column: x => x.LoadId,
                        principalTable: "opening_loads",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "opening_stock_rows",
                columns: table => new
                {
                    MovementId = table.Column<Guid>(type: "uuid", nullable: false),
                    LoadId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProductCode = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    Reused = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_opening_stock_rows", x => x.MovementId);
                    table.ForeignKey(
                        name: "FK_opening_stock_rows_opening_loads_LoadId",
                        column: x => x.LoadId,
                        principalTable: "opening_loads",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_opening_stock_rows_stock_movements_MovementId",
                        column: x => x.MovementId,
                        principalTable: "stock_movements",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "sale_return_items",
                columns: table => new
                {
                    ReturnId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProductId = table.Column<Guid>(type: "uuid", nullable: false),
                    SaleId = table.Column<Guid>(type: "uuid", nullable: false),
                    Quantity = table.Column<int>(type: "integer", nullable: false),
                    Destination = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_sale_return_items", x => new { x.ReturnId, x.ProductId });
                    table.CheckConstraint("ck_sale_return_items_values", "\"Quantity\" > 0 AND \"Amount\" >= 0 AND \"Destination\" IN ('restock', 'damaged')");
                    table.ForeignKey(
                        name: "FK_sale_return_items_sale_items_SaleId_ProductId",
                        columns: x => new { x.SaleId, x.ProductId },
                        principalTable: "sale_items",
                        principalColumns: new[] { "SaleId", "ProductId" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_sale_return_items_sale_returns_ReturnId",
                        column: x => x.ReturnId,
                        principalTable: "sale_returns",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "supplier_credit_settlements",
                columns: table => new
                {
                    PurchaseId = table.Column<Guid>(type: "uuid", nullable: false),
                    AccountId = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    FinancialMovementId = table.Column<Guid>(type: "uuid", nullable: false),
                    Reference = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    SettledOn = table.Column<DateOnly>(type: "date", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_supplier_credit_settlements", x => x.PurchaseId);
                    table.ForeignKey(
                        name: "FK_supplier_credit_settlements_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_supplier_credit_settlements_financial_accounts_AccountId",
                        column: x => x.AccountId,
                        principalTable: "financial_accounts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_supplier_credit_settlements_financial_movements_FinancialMo~",
                        column: x => x.FinancialMovementId,
                        principalTable: "financial_movements",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_supplier_credit_settlements_supplier_credits_PurchaseId",
                        column: x => x.PurchaseId,
                        principalTable: "supplier_credits",
                        principalColumn: "PurchaseId",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_ReturnId",
                table: "stock_movements",
                column: "ReturnId");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_origin",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"SaleId\" IS NULL AND \"PurchaseId\" IS NULL AND \"ReturnId\" IS NULL)\nOR (\"Kind\" IN ('sale', 'reversal')\n    AND \"SaleId\" IS NOT NULL AND \"SaleId\" = \"OriginId\" AND \"PurchaseId\" IS NULL AND \"ReturnId\" IS NULL)\nOR (\"Kind\" IN ('purchase', 'purchase-fix')\n    AND \"PurchaseId\" IS NOT NULL AND \"PurchaseId\" = \"OriginId\" AND \"SaleId\" IS NULL AND \"ReturnId\" IS NULL)\nOR (\"Kind\" = 'return' AND \"ReturnId\" IS NOT NULL\n    AND \"ReturnId\" = \"OriginId\" AND \"SaleId\" IS NOT NULL AND \"PurchaseId\" IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"Quantity\" > 0 AND \"Quantity\" = \"BalanceAfter\")\nOR (\"Kind\" = 'sale' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'reversal' AND \"Quantity\" > 0)\nOR (\"Kind\" = 'purchase' AND \"Quantity\" > 0)\nOR (\"Kind\" = 'purchase-fix' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'return' AND \"Quantity\" > 0)");

            migrationBuilder.CreateIndex(
                name: "IX_purchases_CorrectedById",
                table: "purchases",
                column: "CorrectedById");

            migrationBuilder.AddCheckConstraint(
                name: "ck_purchases_correction",
                table: "purchases",
                sql: "(\"Status\" = 'corrected' AND \"CorrectedAt\" IS NOT NULL AND \"CorrectedAt\" >= \"ReceivedAt\"\n    AND \"CorrectedById\" IS NOT NULL AND \"CorrectionReason\" IS NOT NULL\n    AND length(btrim(\"CorrectionReason\")) > 0)\nOR (\"Status\" <> 'corrected' AND \"CorrectedAt\" IS NULL AND \"CorrectedById\" IS NULL\n    AND \"CorrectionReason\" IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_purchases_status",
                table: "purchases",
                sql: "(\"Status\" = 'draft' AND \"ReceivedAt\" IS NULL AND \"ReceivedById\" IS NULL)\nOR (\"Status\" IN ('received', 'corrected')\n    AND \"ReceivedAt\" IS NOT NULL AND \"ReceivedById\" IS NOT NULL\n    AND \"UpdatedAt\" IS NOT NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_payables_void",
                table: "payables",
                sql: "\"VoidedAt\" IS NULL OR (\"PurchaseId\" IS NOT NULL AND \"VoidedAt\" >= \"CreatedAt\")");

            migrationBuilder.CreateIndex(
                name: "ux_customer_refund_reference",
                table: "financial_movements",
                column: "Reference",
                unique: true,
                filter: " \"Kind\" = 'customer-refund' ");

            migrationBuilder.CreateIndex(
                name: "IX_cash_movements_ReturnId",
                table: "cash_movements",
                column: "ReturnId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_cash_movements_SaleId_Kind",
                table: "cash_movements",
                columns: new[] { "SaleId", "Kind" },
                unique: true,
                filter: " \"SaleId\" IS NOT NULL AND \"ReturnId\" IS NULL ");

            migrationBuilder.AddCheckConstraint(
                name: "ck_cash_movements_origin",
                table: "cash_movements",
                sql: "(\"Kind\" IN ('supply', 'withdrawal')\n AND \"Amount\" > 0 AND \"SaleId\" IS NULL AND \"ReturnId\" IS NULL AND NOT \"PostClose\")\nOR (\"Kind\" = 'receipt' AND \"Amount\" >= 0 AND \"SaleId\" IS NOT NULL\n    AND \"ReturnId\" IS NULL AND NOT \"PostClose\")\nOR (\"Kind\" = 'reversal' AND \"Amount\" >= 0 AND \"SaleId\" IS NOT NULL AND \"ReturnId\" IS NULL)\nOR (\"Kind\" = 'refund' AND \"Amount\" > 0 AND \"SaleId\" IS NOT NULL AND \"ReturnId\" IS NOT NULL)");

            migrationBuilder.CreateIndex(
                name: "IX_opening_loads_ActorId",
                table: "opening_loads",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "ux_opening_loads_origin_cutoff",
                table: "opening_loads",
                columns: new[] { "OriginKey", "CutoffDate" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_opening_payable_rows_LoadId",
                table: "opening_payable_rows",
                column: "LoadId");

            migrationBuilder.CreateIndex(
                name: "IX_opening_receivables_CustomerId",
                table: "opening_receivables",
                column: "CustomerId");

            migrationBuilder.CreateIndex(
                name: "IX_opening_receivables_LoadId",
                table: "opening_receivables",
                column: "LoadId");

            migrationBuilder.CreateIndex(
                name: "ux_opening_receivables_reference",
                table: "opening_receivables",
                column: "Reference",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_opening_stock_rows_LoadId",
                table: "opening_stock_rows",
                column: "LoadId");

            migrationBuilder.CreateIndex(
                name: "IX_sale_return_items_SaleId_ProductId",
                table: "sale_return_items",
                columns: new[] { "SaleId", "ProductId" });

            migrationBuilder.CreateIndex(
                name: "IX_sale_returns_ActorId",
                table: "sale_returns",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "IX_sale_returns_RefundMovementId",
                table: "sale_returns",
                column: "RefundMovementId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_sale_returns_SaleId",
                table: "sale_returns",
                column: "SaleId");

            migrationBuilder.CreateIndex(
                name: "IX_supplier_credit_settlements_ActorId",
                table: "supplier_credit_settlements",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "IX_supplier_credit_settlements_FinancialMovementId",
                table: "supplier_credit_settlements",
                column: "FinancialMovementId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_supplier_credit_settlements_account_reference",
                table: "supplier_credit_settlements",
                columns: new[] { "AccountId", "Reference" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_cash_movements_sale_returns_ReturnId",
                table: "cash_movements",
                column: "ReturnId",
                principalTable: "sale_returns",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_purchases_erp_users_CorrectedById",
                table: "purchases",
                column: "CorrectedById",
                principalTable: "erp_users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_stock_movements_sale_returns_ReturnId",
                table: "stock_movements",
                column: "ReturnId",
                principalTable: "sale_returns",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM purchases WHERE "CorrectedAt" IS NOT NULL)
                        OR EXISTS (SELECT 1 FROM supplier_credits)
                        OR EXISTS (SELECT 1 FROM sale_returns)
                        OR EXISTS (SELECT 1 FROM opening_loads) THEN
                        RAISE EXCEPTION 'Restaure um backup para voltar a versão com correções, devoluções ou aberturas.';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_cash_movements_sale_returns_ReturnId",
                table: "cash_movements");

            migrationBuilder.DropForeignKey(
                name: "FK_purchases_erp_users_CorrectedById",
                table: "purchases");

            migrationBuilder.DropForeignKey(
                name: "FK_stock_movements_sale_returns_ReturnId",
                table: "stock_movements");

            migrationBuilder.DropTable(
                name: "opening_payable_rows");

            migrationBuilder.DropTable(
                name: "opening_receivables");

            migrationBuilder.DropTable(
                name: "opening_stock_rows");

            migrationBuilder.DropTable(
                name: "sale_return_items");

            migrationBuilder.DropTable(
                name: "supplier_credit_settlements");

            migrationBuilder.DropTable(
                name: "opening_loads");

            migrationBuilder.DropTable(
                name: "sale_returns");

            migrationBuilder.DropTable(
                name: "supplier_credits");

            migrationBuilder.DropIndex(
                name: "IX_stock_movements_ReturnId",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_origin",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements");

            migrationBuilder.DropIndex(
                name: "IX_purchases_CorrectedById",
                table: "purchases");

            migrationBuilder.DropCheckConstraint(
                name: "ck_purchases_correction",
                table: "purchases");

            migrationBuilder.DropCheckConstraint(
                name: "ck_purchases_status",
                table: "purchases");

            migrationBuilder.DropCheckConstraint(
                name: "ck_payables_void",
                table: "payables");

            migrationBuilder.DropIndex(
                name: "ux_customer_refund_reference",
                table: "financial_movements");

            migrationBuilder.DropIndex(
                name: "IX_cash_movements_ReturnId",
                table: "cash_movements");

            migrationBuilder.DropIndex(
                name: "IX_cash_movements_SaleId_Kind",
                table: "cash_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_cash_movements_origin",
                table: "cash_movements");

            migrationBuilder.DropColumn(
                name: "ReturnId",
                table: "stock_movements");

            migrationBuilder.DropColumn(
                name: "CorrectedAt",
                table: "purchases");

            migrationBuilder.DropColumn(
                name: "CorrectedById",
                table: "purchases");

            migrationBuilder.DropColumn(
                name: "CorrectionReason",
                table: "purchases");

            migrationBuilder.DropColumn(
                name: "VoidedAt",
                table: "payables");

            migrationBuilder.DropColumn(
                name: "ReturnId",
                table: "cash_movements");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_origin",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"SaleId\" IS NULL AND \"PurchaseId\" IS NULL)\nOR (\"Kind\" IN ('sale', 'reversal')\n    AND \"SaleId\" IS NOT NULL AND \"SaleId\" = \"OriginId\" AND \"PurchaseId\" IS NULL)\nOR (\"Kind\" = 'purchase' AND \"PurchaseId\" IS NOT NULL\n    AND \"PurchaseId\" = \"OriginId\" AND \"SaleId\" IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"Quantity\" > 0 AND \"Quantity\" = \"BalanceAfter\")\nOR (\"Kind\" = 'sale' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'reversal' AND \"Quantity\" > 0)\nOR (\"Kind\" = 'purchase' AND \"Quantity\" > 0)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_purchases_status",
                table: "purchases",
                sql: "(\"Status\" = 'draft' AND \"ReceivedAt\" IS NULL AND \"ReceivedById\" IS NULL)\nOR (\"Status\" = 'received' AND \"ReceivedAt\" IS NOT NULL AND \"ReceivedById\" IS NOT NULL\n    AND \"UpdatedAt\" IS NOT NULL)");

            migrationBuilder.CreateIndex(
                name: "IX_cash_movements_SaleId_Kind",
                table: "cash_movements",
                columns: new[] { "SaleId", "Kind" },
                unique: true,
                filter: "\"SaleId\" IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_cash_movements_origin",
                table: "cash_movements",
                sql: "(\"Kind\" IN ('supply', 'withdrawal')\n AND \"Amount\" > 0 AND \"SaleId\" IS NULL AND NOT \"PostClose\")\nOR (\"Kind\" = 'receipt' AND \"Amount\" >= 0 AND \"SaleId\" IS NOT NULL AND NOT \"PostClose\")\nOR (\"Kind\" = 'reversal' AND \"Amount\" >= 0 AND \"SaleId\" IS NOT NULL)");
        }
    }
}
