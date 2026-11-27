using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class CashSaleTransactions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "SaleId",
                table: "stock_movements",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ConfirmedDraftUpdatedAt",
                table: "sales",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "sale_events",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    SaleId = table.Column<Guid>(type: "uuid", nullable: false),
                    Kind = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Reason = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_sale_events", x => x.Id);
                    table.CheckConstraint("ck_sale_events_kind", "\"Kind\" IN ('confirmation', 'cancellation')");
                    table.ForeignKey(
                        name: "FK_sale_events_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_sale_events_sales_SaleId",
                        column: x => x.SaleId,
                        principalTable: "sales",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_SaleId",
                table: "stock_movements",
                column: "SaleId");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_movements_sale",
                table: "stock_movements",
                sql: "(\"Kind\" = 'opening' AND \"SaleId\" IS NULL)\nOR (\"Kind\" IN ('sale', 'reversal')\n    AND \"SaleId\" IS NOT NULL AND \"SaleId\" = \"OriginId\")");

            migrationBuilder.CreateIndex(
                name: "IX_sales_CashSessionId",
                table: "sales",
                column: "CashSessionId");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_confirmation_revision",
                table: "sales",
                sql: " (\"ConfirmedAt\" IS NULL) = (\"ConfirmedDraftUpdatedAt\" IS NULL) ");

            migrationBuilder.CreateIndex(
                name: "IX_sale_events_ActorId",
                table: "sale_events",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "IX_sale_events_SaleId_Kind",
                table: "sale_events",
                columns: new[] { "SaleId", "Kind" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_cash_movements_sales_SaleId",
                table: "cash_movements",
                column: "SaleId",
                principalTable: "sales",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_sales_cash_sessions_CashSessionId",
                table: "sales",
                column: "CashSessionId",
                principalTable: "cash_sessions",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_stock_movements_sales_SaleId",
                table: "stock_movements",
                column: "SaleId",
                principalTable: "sales",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM sales WHERE "ConfirmedAt" IS NOT NULL) THEN
                        RAISE EXCEPTION 'Restaure um backup completo para voltar uma migração com vendas confirmadas.';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_cash_movements_sales_SaleId",
                table: "cash_movements");

            migrationBuilder.DropForeignKey(
                name: "FK_sales_cash_sessions_CashSessionId",
                table: "sales");

            migrationBuilder.DropForeignKey(
                name: "FK_stock_movements_sales_SaleId",
                table: "stock_movements");

            migrationBuilder.DropTable(
                name: "sale_events");

            migrationBuilder.DropIndex(
                name: "IX_stock_movements_SaleId",
                table: "stock_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_movements_sale",
                table: "stock_movements");

            migrationBuilder.DropIndex(
                name: "IX_sales_CashSessionId",
                table: "sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_confirmation_revision",
                table: "sales");

            migrationBuilder.DropColumn(
                name: "SaleId",
                table: "stock_movements");

            migrationBuilder.DropColumn(
                name: "ConfirmedDraftUpdatedAt",
                table: "sales");
        }
    }
}
