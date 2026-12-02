using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class PilotStockCounts : Migration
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

            migrationBuilder.AddColumn<Guid>(
                name: "CountId",
                table: "stock_movements",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "stock_counts",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ProductId = table.Column<Guid>(type: "uuid", nullable: false),
                    Sku = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    ProductName = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    Status = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    ExpectedOnHand = table.Column<int>(type: "integer", nullable: false),
                    MovementVersion = table.Column<long>(type: "bigint", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    CreatedById = table.Column<Guid>(type: "uuid", nullable: false),
                    CountedOnHand = table.Column<int>(type: "integer", nullable: true),
                    Reason = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    CountedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    CountedById = table.Column<Guid>(type: "uuid", nullable: true),
                    ApprovedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    ApprovedById = table.Column<Guid>(type: "uuid", nullable: true),
                    AbandonedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    AbandonedById = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_stock_counts", x => x.Id);
                    table.CheckConstraint("ck_stock_counts_abandonment", "(\"Status\" = 'abandoned' AND \"AbandonedAt\" IS NOT NULL AND \"AbandonedById\" IS NOT NULL)\nOR (\"Status\" <> 'abandoned' AND \"AbandonedAt\" IS NULL AND \"AbandonedById\" IS NULL)");
                    table.CheckConstraint("ck_stock_counts_approval", "(\"Status\" = 'approved' AND \"ApprovedAt\" IS NOT NULL AND \"ApprovedById\" IS NOT NULL)\nOR (\"Status\" <> 'approved' AND \"ApprovedAt\" IS NULL AND \"ApprovedById\" IS NULL)");
                    table.CheckConstraint("ck_stock_counts_count", "(\"CountedOnHand\" IS NULL AND \"CountedAt\" IS NULL AND \"CountedById\" IS NULL AND \"Reason\" IS NULL)\nOR (\"CountedOnHand\" IS NOT NULL AND \"CountedOnHand\" >= 0 AND \"CountedAt\" IS NOT NULL\n    AND \"CountedById\" IS NOT NULL AND (\"Reason\" IS NULL OR length(btrim(\"Reason\")) > 0)\n    AND (\"CountedOnHand\" = \"ExpectedOnHand\" OR \"Reason\" IS NOT NULL))");
                    table.CheckConstraint("ck_stock_counts_snapshot", " \"ExpectedOnHand\" >= 0 AND \"MovementVersion\" >= 0 ");
                    table.CheckConstraint("ck_stock_counts_status", "(\"Status\" = 'draft' AND \"CountedOnHand\" IS NULL)\nOR (\"Status\" IN ('review', 'approved') AND \"CountedOnHand\" IS NOT NULL\n    AND \"CountedOnHand\" <> \"ExpectedOnHand\")\nOR (\"Status\" = 'matched' AND \"CountedOnHand\" IS NOT NULL AND \"CountedOnHand\" = \"ExpectedOnHand\")\nOR \"Status\" = 'abandoned'");
                    table.ForeignKey(
                        name: "FK_stock_counts_erp_users_AbandonedById",
                        column: x => x.AbandonedById,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_counts_erp_users_ApprovedById",
                        column: x => x.ApprovedById,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_counts_erp_users_CountedById",
                        column: x => x.CountedById,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_counts_erp_users_CreatedById",
                        column: x => x.CreatedById,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_counts_products_ProductId",
                        column: x => x.ProductId,
                        principalTable: "products",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_CountId",
                table: "stock_movements",
                column: "CountId",
                unique: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_origin",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"SaleId\" IS NULL AND \"PurchaseId\" IS NULL\n    AND \"ReturnId\" IS NULL AND \"CountId\" IS NULL)\nOR (\"Kind\" IN ('sale', 'reversal') AND \"SaleId\" IS NOT NULL\n    AND \"SaleId\" = \"OriginId\" AND \"PurchaseId\" IS NULL AND \"ReturnId\" IS NULL AND \"CountId\" IS NULL)\nOR (\"Kind\" IN ('purchase', 'purchase-fix')\n    AND \"PurchaseId\" IS NOT NULL AND \"PurchaseId\" = \"OriginId\" AND \"SaleId\" IS NULL\n    AND \"ReturnId\" IS NULL AND \"CountId\" IS NULL)\nOR (\"Kind\" = 'return' AND \"ReturnId\" IS NOT NULL\n    AND \"ReturnId\" = \"OriginId\" AND \"SaleId\" IS NOT NULL AND \"PurchaseId\" IS NULL AND \"CountId\" IS NULL)\nOR (\"Kind\" = 'adjustment' AND \"CountId\" IS NOT NULL AND \"CountId\" = \"OriginId\"\n    AND \"SaleId\" IS NULL AND \"PurchaseId\" IS NULL AND \"ReturnId\" IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"Quantity\" > 0 AND \"Quantity\" = \"BalanceAfter\")\nOR (\"Kind\" = 'sale' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'reversal' AND \"Quantity\" > 0)\nOR (\"Kind\" = 'purchase' AND \"Quantity\" > 0)\nOR (\"Kind\" = 'purchase-fix' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'return' AND \"Quantity\" > 0)\nOR (\"Kind\" = 'adjustment' AND \"Quantity\" <> 0)");

            migrationBuilder.CreateIndex(
                name: "IX_stock_counts_AbandonedById",
                table: "stock_counts",
                column: "AbandonedById");

            migrationBuilder.CreateIndex(
                name: "IX_stock_counts_ApprovedById",
                table: "stock_counts",
                column: "ApprovedById");

            migrationBuilder.CreateIndex(
                name: "IX_stock_counts_CountedById",
                table: "stock_counts",
                column: "CountedById");

            migrationBuilder.CreateIndex(
                name: "IX_stock_counts_CreatedAt_Id",
                table: "stock_counts",
                columns: new[] { "CreatedAt", "Id" });

            migrationBuilder.CreateIndex(
                name: "IX_stock_counts_CreatedById",
                table: "stock_counts",
                column: "CreatedById");

            migrationBuilder.CreateIndex(
                name: "IX_stock_counts_ProductId",
                table: "stock_counts",
                column: "ProductId");

            migrationBuilder.AddForeignKey(
                name: "FK_stock_movements_stock_counts_CountId",
                table: "stock_movements",
                column: "CountId",
                principalTable: "stock_counts",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM stock_counts) THEN
                        RAISE EXCEPTION 'Restaure um backup para voltar a versão com contagens registradas.';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_stock_movements_stock_counts_CountId",
                table: "stock_movements");

            migrationBuilder.DropTable(
                name: "stock_counts");

            migrationBuilder.DropIndex(
                name: "IX_stock_movements_CountId",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_origin",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements");

            migrationBuilder.DropColumn(
                name: "CountId",
                table: "stock_movements");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_origin",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"SaleId\" IS NULL AND \"PurchaseId\" IS NULL AND \"ReturnId\" IS NULL)\nOR (\"Kind\" IN ('sale', 'reversal')\n    AND \"SaleId\" IS NOT NULL AND \"SaleId\" = \"OriginId\" AND \"PurchaseId\" IS NULL AND \"ReturnId\" IS NULL)\nOR (\"Kind\" IN ('purchase', 'purchase-fix')\n    AND \"PurchaseId\" IS NOT NULL AND \"PurchaseId\" = \"OriginId\" AND \"SaleId\" IS NULL AND \"ReturnId\" IS NULL)\nOR (\"Kind\" = 'return' AND \"ReturnId\" IS NOT NULL\n    AND \"ReturnId\" = \"OriginId\" AND \"SaleId\" IS NOT NULL AND \"PurchaseId\" IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_quantity",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"Quantity\" > 0 AND \"Quantity\" = \"BalanceAfter\")\nOR (\"Kind\" = 'sale' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'reversal' AND \"Quantity\" > 0)\nOR (\"Kind\" = 'purchase' AND \"Quantity\" > 0)\nOR (\"Kind\" = 'purchase-fix' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'return' AND \"Quantity\" > 0)");
        }
    }
}
