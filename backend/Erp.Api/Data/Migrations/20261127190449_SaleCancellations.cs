using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class SaleCancellations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CancellationReason",
                table: "sales",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "CancelledAt",
                table: "sales",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "CancelledById",
                table: "sales",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_sales_CancelledById",
                table: "sales",
                column: "CancelledById");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_cancellation",
                table: "sales",
                sql: "(\"Status\" <> 'cancelled' AND \"CancelledAt\" IS NULL AND \"CancelledById\" IS NULL AND \"CancellationReason\" IS NULL)\nOR (\"Status\" = 'cancelled' AND \"CancelledAt\" IS NOT NULL AND \"CancelledById\" IS NOT NULL\n    AND \"CancellationReason\" IS NOT NULL AND btrim(\"CancellationReason\") <> '')");

            migrationBuilder.AddForeignKey(
                name: "FK_sales_erp_users_CancelledById",
                table: "sales",
                column: "CancelledById",
                principalTable: "erp_users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM sales WHERE "Status" = 'cancelled') THEN
                        RAISE EXCEPTION 'Restaure um backup completo para voltar uma migração com vendas estornadas.';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_sales_erp_users_CancelledById",
                table: "sales");

            migrationBuilder.DropIndex(
                name: "IX_sales_CancelledById",
                table: "sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_cancellation",
                table: "sales");

            migrationBuilder.DropColumn(
                name: "CancellationReason",
                table: "sales");

            migrationBuilder.DropColumn(
                name: "CancelledAt",
                table: "sales");

            migrationBuilder.DropColumn(
                name: "CancelledById",
                table: "sales");
        }
    }
}
