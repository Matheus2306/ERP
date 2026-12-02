using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class PilotPurchasesCustomersAndPayments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_sale",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_status",
                table: "sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_purchases_status",
                table: "purchases");

            migrationBuilder.AddColumn<Guid>(
                name: "PurchaseId",
                table: "stock_movements",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "CustomerId",
                table: "sales",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CustomerName",
                table: "sales",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PaymentAccountId",
                table: "sales",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PaymentMethod",
                table: "sales",
                type: "character varying(8)",
                maxLength: 8,
                nullable: false,
                defaultValue: "cash");

            migrationBuilder.AddColumn<string>(
                name: "PaymentReference",
                table: "sales",
                type: "character varying(80)",
                maxLength: 80,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "DueDate",
                table: "purchases",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ReceivedAt",
                table: "purchases",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ReceivedById",
                table: "purchases",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "Total",
                table: "purchases",
                type: "numeric(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "UpdatedAt",
                table: "purchases",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "card_receivables",
                columns: table => new
                {
                    SaleId = table.Column<Guid>(type: "uuid", nullable: false),
                    GrossAmount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    DueDate = table.Column<DateOnly>(type: "date", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_card_receivables", x => x.SaleId);
                    table.CheckConstraint("ck_card_receivables_gross", " \"GrossAmount\" >= 0 ");
                    table.ForeignKey(
                        name: "FK_card_receivables_sales_SaleId",
                        column: x => x.SaleId,
                        principalTable: "sales",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "catalog_imports",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ContentHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    CreatedCount = table.Column<int>(type: "integer", nullable: false),
                    ExistingCount = table.Column<int>(type: "integer", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    ConfirmedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_catalog_imports", x => x.Id);
                    table.CheckConstraint("ck_catalog_imports_counts", "\"CreatedCount\" >= 0 AND \"ExistingCount\" >= 0 AND\n\"CreatedCount\" + \"ExistingCount\" BETWEEN 1 AND 1000");
                    table.ForeignKey(
                        name: "FK_catalog_imports_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "customers",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Code = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    Name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_customers", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "financial_accounts",
                columns: table => new
                {
                    Id = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_financial_accounts", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "payables",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    PurchaseId = table.Column<Guid>(type: "uuid", nullable: true),
                    SupplierId = table.Column<Guid>(type: "uuid", nullable: false),
                    Reference = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    DueDate = table.Column<DateOnly>(type: "date", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    CreatedById = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_payables", x => x.Id);
                    table.CheckConstraint("ck_payables_amount", " \"Amount\" > 0 ");
                    table.ForeignKey(
                        name: "FK_payables_erp_users_CreatedById",
                        column: x => x.CreatedById,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_payables_purchases_PurchaseId",
                        column: x => x.PurchaseId,
                        principalTable: "purchases",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_payables_suppliers_SupplierId",
                        column: x => x.SupplierId,
                        principalTable: "suppliers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "purchase_items",
                columns: table => new
                {
                    PurchaseId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProductId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProductName = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    Sku = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    Quantity = table.Column<int>(type: "integer", nullable: false),
                    UnitCost = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    LineTotal = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_purchase_items", x => new { x.PurchaseId, x.ProductId });
                    table.CheckConstraint("ck_purchase_items_values", "\"Quantity\" BETWEEN 1 AND 1000000\nAND \"UnitCost\" >= 0 AND \"LineTotal\" = \"Quantity\" * \"UnitCost\"");
                    table.ForeignKey(
                        name: "FK_purchase_items_products_ProductId",
                        column: x => x.ProductId,
                        principalTable: "products",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_purchase_items_purchases_PurchaseId",
                        column: x => x.PurchaseId,
                        principalTable: "purchases",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "financial_movements",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    AccountId = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Kind = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    OriginId = table.Column<Guid>(type: "uuid", nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    Reference = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    OccurredOn = table.Column<DateOnly>(type: "date", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_financial_movements", x => x.Id);
                    table.CheckConstraint("ck_financial_movements_sign", "(\"Kind\" IN ('supplier-payment', 'customer-refund') AND \"Amount\" <= 0)\nOR (\"Kind\" IN ('pix-receipt', 'card-settlement', 'supplier-refund')\n    AND \"Amount\" >= 0)");
                    table.ForeignKey(
                        name: "FK_financial_movements_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_financial_movements_financial_accounts_AccountId",
                        column: x => x.AccountId,
                        principalTable: "financial_accounts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.InsertData(
                table: "financial_accounts",
                columns: new[] { "Id", "Name" },
                values: new object[,]
                {
                    { "bank", "Conta bancária" },
                    { "treasury", "Tesouraria" }
                });

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_PurchaseId",
                table: "stock_movements",
                column: "PurchaseId");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_origin",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"SaleId\" IS NULL AND \"PurchaseId\" IS NULL)\nOR (\"Kind\" IN ('sale', 'reversal')\n    AND \"SaleId\" IS NOT NULL AND \"SaleId\" = \"OriginId\" AND \"PurchaseId\" IS NULL)\nOR (\"Kind\" = 'purchase' AND \"PurchaseId\" IS NOT NULL\n    AND \"PurchaseId\" = \"OriginId\" AND \"SaleId\" IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"Quantity\" > 0 AND \"Quantity\" = \"BalanceAfter\")\nOR (\"Kind\" = 'sale' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'reversal' AND \"Quantity\" > 0)\nOR (\"Kind\" = 'purchase' AND \"Quantity\" > 0)");

            migrationBuilder.CreateIndex(
                name: "IX_sales_CustomerId",
                table: "sales",
                column: "CustomerId");

            migrationBuilder.CreateIndex(
                name: "IX_sales_PaymentAccountId",
                table: "sales",
                column: "PaymentAccountId");

            migrationBuilder.CreateIndex(
                name: "ux_sales_payment_reference",
                table: "sales",
                columns: new[] { "PaymentMethod", "PaymentReference" },
                unique: true,
                filter: " \"PaymentReference\" IS NOT NULL ");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_customer",
                table: "sales",
                sql: "(\"CustomerId\" IS NULL AND \"CustomerName\" IS NULL) OR\n(\"CustomerId\" IS NOT NULL AND \"CustomerName\" IS NOT NULL AND btrim(\"CustomerName\") <> '')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_payment",
                table: "sales",
                sql: "(\"PaymentMethod\" = 'cash' AND \"PaymentReference\" IS NULL AND \"PaymentAccountId\" IS NULL)\nOR (\"PaymentMethod\" = 'pix' AND \"PaymentReference\" IS NOT NULL AND \"PaymentAccountId\" IS NOT NULL)\nOR (\"PaymentMethod\" = 'card' AND \"PaymentReference\" IS NOT NULL AND \"PaymentAccountId\" IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_status",
                table: "sales",
                sql: "(\"Status\" = 'draft' AND \"ConfirmedAt\" IS NULL AND \"CashSessionId\" IS NULL AND \"PaymentMethod\" = 'cash') OR\n(\"Status\" IN ('confirmed', 'cancelled') AND \"ConfirmedAt\" IS NOT NULL AND\n ((\"PaymentMethod\" = 'cash' AND \"CashSessionId\" IS NOT NULL) OR\n  (\"PaymentMethod\" IN ('pix', 'card') AND \"CashSessionId\" IS NULL)))");

            migrationBuilder.CreateIndex(
                name: "IX_purchases_ReceivedById",
                table: "purchases",
                column: "ReceivedById");

            migrationBuilder.AddCheckConstraint(
                name: "ck_purchases_draft_values",
                table: "purchases",
                sql: "(\"UpdatedAt\" IS NULL AND \"DueDate\" IS NULL AND \"Total\" IS NULL)\nOR (\"UpdatedAt\" IS NOT NULL AND \"DueDate\" IS NOT NULL AND \"Total\" IS NOT NULL AND \"Total\" > 0)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_purchases_status",
                table: "purchases",
                sql: "(\"Status\" = 'draft' AND \"ReceivedAt\" IS NULL AND \"ReceivedById\" IS NULL)\nOR (\"Status\" = 'received' AND \"ReceivedAt\" IS NOT NULL AND \"ReceivedById\" IS NOT NULL\n    AND \"UpdatedAt\" IS NOT NULL)");

            migrationBuilder.CreateIndex(
                name: "IX_card_receivables_DueDate",
                table: "card_receivables",
                column: "DueDate");

            migrationBuilder.CreateIndex(
                name: "IX_catalog_imports_ActorId",
                table: "catalog_imports",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "ux_customers_code",
                table: "customers",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_financial_movements_AccountId",
                table: "financial_movements",
                column: "AccountId");

            migrationBuilder.CreateIndex(
                name: "IX_financial_movements_ActorId",
                table: "financial_movements",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "IX_financial_movements_Kind_OriginId",
                table: "financial_movements",
                columns: new[] { "Kind", "OriginId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_financial_movements_OccurredOn",
                table: "financial_movements",
                column: "OccurredOn");

            migrationBuilder.CreateIndex(
                name: "IX_payables_CreatedById",
                table: "payables",
                column: "CreatedById");

            migrationBuilder.CreateIndex(
                name: "IX_payables_PurchaseId",
                table: "payables",
                column: "PurchaseId",
                unique: true,
                filter: " \"PurchaseId\" IS NOT NULL ");

            migrationBuilder.CreateIndex(
                name: "IX_payables_SupplierId",
                table: "payables",
                column: "SupplierId");

            migrationBuilder.CreateIndex(
                name: "IX_purchase_items_ProductId",
                table: "purchase_items",
                column: "ProductId");

            migrationBuilder.AddForeignKey(
                name: "FK_purchases_erp_users_ReceivedById",
                table: "purchases",
                column: "ReceivedById",
                principalTable: "erp_users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_sales_customers_CustomerId",
                table: "sales",
                column: "CustomerId",
                principalTable: "customers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_sales_financial_accounts_PaymentAccountId",
                table: "sales",
                column: "PaymentAccountId",
                principalTable: "financial_accounts",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_stock_movements_purchases_PurchaseId",
                table: "stock_movements",
                column: "PurchaseId",
                principalTable: "purchases",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM purchase_items)
                        OR EXISTS (SELECT 1 FROM customers)
                        OR EXISTS (SELECT 1 FROM card_receivables)
                        OR EXISTS (SELECT 1 FROM financial_movements)
                        OR EXISTS (SELECT 1 FROM catalog_imports) THEN
                        RAISE EXCEPTION 'Restaure um backup completo para voltar a migração do piloto com dados gravados.';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_purchases_erp_users_ReceivedById",
                table: "purchases");

            migrationBuilder.DropForeignKey(
                name: "FK_sales_customers_CustomerId",
                table: "sales");

            migrationBuilder.DropForeignKey(
                name: "FK_sales_financial_accounts_PaymentAccountId",
                table: "sales");

            migrationBuilder.DropForeignKey(
                name: "FK_stock_movements_purchases_PurchaseId",
                table: "stock_movements");

            migrationBuilder.DropTable(
                name: "card_receivables");

            migrationBuilder.DropTable(
                name: "catalog_imports");

            migrationBuilder.DropTable(
                name: "customers");

            migrationBuilder.DropTable(
                name: "financial_movements");

            migrationBuilder.DropTable(
                name: "payables");

            migrationBuilder.DropTable(
                name: "purchase_items");

            migrationBuilder.DropTable(
                name: "financial_accounts");

            migrationBuilder.DropIndex(
                name: "IX_stock_movements_PurchaseId",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_origin",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements");

            migrationBuilder.DropIndex(
                name: "IX_sales_CustomerId",
                table: "sales");

            migrationBuilder.DropIndex(
                name: "IX_sales_PaymentAccountId",
                table: "sales");

            migrationBuilder.DropIndex(
                name: "ux_sales_payment_reference",
                table: "sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_customer",
                table: "sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_payment",
                table: "sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_status",
                table: "sales");

            migrationBuilder.DropIndex(
                name: "IX_purchases_ReceivedById",
                table: "purchases");

            migrationBuilder.DropCheckConstraint(
                name: "ck_purchases_draft_values",
                table: "purchases");

            migrationBuilder.DropCheckConstraint(
                name: "ck_purchases_status",
                table: "purchases");

            migrationBuilder.DropColumn(
                name: "PurchaseId",
                table: "stock_movements");

            migrationBuilder.DropColumn(
                name: "CustomerId",
                table: "sales");

            migrationBuilder.DropColumn(
                name: "CustomerName",
                table: "sales");

            migrationBuilder.DropColumn(
                name: "PaymentAccountId",
                table: "sales");

            migrationBuilder.DropColumn(
                name: "PaymentMethod",
                table: "sales");

            migrationBuilder.DropColumn(
                name: "PaymentReference",
                table: "sales");

            migrationBuilder.DropColumn(
                name: "DueDate",
                table: "purchases");

            migrationBuilder.DropColumn(
                name: "ReceivedAt",
                table: "purchases");

            migrationBuilder.DropColumn(
                name: "ReceivedById",
                table: "purchases");

            migrationBuilder.DropColumn(
                name: "Total",
                table: "purchases");

            migrationBuilder.DropColumn(
                name: "UpdatedAt",
                table: "purchases");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"Quantity\" > 0 AND \"Quantity\" = \"BalanceAfter\")\nOR (\"Kind\" = 'sale' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'reversal' AND \"Quantity\" > 0)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_sale",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"SaleId\" IS NULL)\nOR (\"Kind\" IN ('sale', 'reversal')\n    AND \"SaleId\" IS NOT NULL AND \"SaleId\" = \"OriginId\")");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_status",
                table: "sales",
                sql: "(\"Status\" = 'draft' AND \"ConfirmedAt\" IS NULL AND \"CashSessionId\" IS NULL) OR\n(\"Status\" IN ('confirmed', 'cancelled') AND \"ConfirmedAt\" IS NOT NULL AND \"CashSessionId\" IS NOT NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_purchases_status",
                table: "purchases",
                sql: "\"Status\" = 'draft'");
        }
    }
}
