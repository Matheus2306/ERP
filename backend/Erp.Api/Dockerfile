FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY backend/Erp.Api/Erp.Api.csproj backend/Erp.Api/
RUN dotnet restore backend/Erp.Api/Erp.Api.csproj
COPY backend/Erp.Api/ backend/Erp.Api/
RUN dotnet publish backend/Erp.Api/Erp.Api.csproj --no-restore -c Release -o /publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /publish/ .
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "Erp.Api.dll"]
