.DEFAULT_GOAL := help

APP_NAME := email-tracker
BIN_DIR := bin
CMD_PATH := ./cmd/server
PORT ?= 8080
DB ?= ./dev.db
RATE ?= 100

.PHONY: help tidy fmt vet test build run dev watch air clean docker-build docker-run

help:
	@echo "Available targets:"
	@echo "  make tidy         - tidy and verify module dependencies"
	@echo "  make fmt          - format all Go files"
	@echo "  make vet          - run go vet static checks"
	@echo "  make test         - run test suite"
	@echo "  make build        - build binary into bin/"
	@echo "  make run          - run server with defaults"
	@echo "  make dev          - run server with dev overrides"
	@echo "  make watch        - run with live reload (air)"
	@echo "  make air          - alias for make watch"
	@echo "  make clean        - remove build artifacts and local db"
	@echo "  make docker-build - build docker image"
	@echo "  make docker-run   - run docker image"
	@echo ""
	@echo "Configurable vars: PORT=$(PORT) DB=$(DB) RATE=$(RATE)"

tidy:
	go mod tidy

fmt:
	go fmt ./...

vet:
	go vet ./...

test:
	go test -v ./...

build:
	mkdir -p $(BIN_DIR)
	go build -o $(BIN_DIR)/$(APP_NAME) $(CMD_PATH)

run:
	go run $(CMD_PATH) -port $(PORT) -db $(DB) -rate $(RATE)

dev:
	go run $(CMD_PATH) -port 8080 -db ./dev.db -rate 200

watch:
	air

air:
	$(MAKE) watch

clean:
	rm -rf $(BIN_DIR)/
	rm -f ./dev.db ./tracker.db

docker-build:
	docker build -t $(APP_NAME) .

docker-run:
	docker run -p $(PORT):$(PORT) -v $(PWD)/data:/data $(APP_NAME)