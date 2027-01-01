from app.config import settings
from opensearchpy import OpenSearch
import json
import traceback

auth = None
if settings.opensearch_user:
    auth = (settings.opensearch_user, settings.opensearch_password)

client = OpenSearch(
    hosts=[{
        "host": settings.opensearch_host,
        "port": settings.opensearch_port
    }],
    http_auth=auth,
    use_ssl=settings.opensearch_use_ssl,
    verify_certs=settings.opensearch_verify_certs,
    ssl_show_warn=False,
    timeout=30
)

indexes = [
    settings.opensearch_index_documents,
    settings.opensearch_index_chunks
]

fields = [
    "category_id",
    "subcategory_id",
    "subject_category_id",
    "subject_subcategory_id",
    "dak_category_id",
    "dak_subcategory_id",
    "legacy_document_category_id",
    "legacy_document_subcategory_id",
    "classification_source",
    "classification_source_id",
    "classification_version"
]

metadata_source_fields = fields + [
    "document_id",
    "document_type",
    "context_type",
    "context_id",
    "office_file_id"
]

print("=" * 85)
print("SMARTDMS - READ ONLY OPENSEARCH CLASSIFICATION AUDIT")
print("=" * 85)

print("\nCONFIGURATION")
print("Host:", settings.opensearch_host)
print("Port:", settings.opensearch_port)
print("Documents index:", settings.opensearch_index_documents)
print("Chunks index:", settings.opensearch_index_chunks)
print("SSL:", settings.opensearch_use_ssl)

try:
    print("\nCLUSTER INFORMATION")
    print(json.dumps(client.info(), indent=2, default=str))

    for index in indexes:
        print("\n" + "=" * 85)
        print("INDEX:", index)
        print("=" * 85)

        try:
            if not client.indices.exists(index=index):
                print("RESULT: INDEX DOES NOT EXIST")
                continue

            mapping_response = client.indices.get_mapping(index=index)
            index_mapping = mapping_response.get(index, {})
            mappings = index_mapping.get("mappings", {})
            properties = mappings.get("properties", {})

            print("\nCLASSIFICATION FIELD MAPPINGS")
            for field in fields:
                definition = properties.get(field)
                print(f"{field}:")
                print(json.dumps(definition, indent=2, default=str)
                      if definition is not None else "NOT MAPPED")

            count_result = client.count(index=index)
            print("\nTOTAL DOCUMENT COUNT:", count_result.get("count"))

            print("\nFIELD POPULATION")
            for field in fields:
                try:
                    result = client.count(
                        index=index,
                        body={
                            "query": {
                                "exists": {
                                    "field": field
                                }
                            }
                        }
                    )
                    print(f"{field}: {result.get('count', 0)}")
                except Exception as exc:
                    print(f"{field}: QUERY ERROR: {exc}")

            print("\nCLASSIFICATION VALUE SAMPLES")
            for field in fields:
                try:
                    result = client.search(
                        index=index,
                        body={
                            "size": 0,
                            "aggs": {
                                "values": {
                                    "terms": {
                                        "field": field,
                                        "size": 15
                                    }
                                }
                            }
                        }
                    )
                    buckets = (
                        result.get("aggregations", {})
                        .get("values", {})
                        .get("buckets", [])
                    )
                    print(f"{field}:")
                    for bucket in buckets:
                        print("  ", bucket["key"], "=>", bucket["doc_count"])
                    if not buckets:
                        print("   No aggregation values returned.")
                except Exception as exc:
                    print(f"{field}: AGGREGATION NOT AVAILABLE: {exc}")

            print("\nMETADATA DOCUMENT SAMPLES (MAXIMUM 10)")
            try:
                result = client.search(
                    index=index,
                    body={
                        "size": 10,
                        "_source": metadata_source_fields,
                        "query": {
                            "bool": {
                                "should": [
                                    {"exists": {"field": field}}
                                    for field in fields
                                ],
                                "minimum_should_match": 1
                            }
                        }
                    }
                )

                hits = result.get("hits", {}).get("hits", [])
                if not hits:
                    print("No documents with the checked classification fields.")
                for hit in hits:
                    print(json.dumps({
                        "_id": hit.get("_id"),
                        "_source": hit.get("_source", {})
                    }, indent=2, default=str))
            except Exception as exc:
                print("SAMPLE QUERY ERROR:", repr(exc))

        except Exception as exc:
            print("INDEX AUDIT ERROR:", repr(exc))

except Exception as exc:
    print("\nOPENSEARCH CONNECTION ERROR:", repr(exc))
    traceback.print_exc()

finally:
    try:
        client.close()
    except Exception:
        pass

print("\n" + "=" * 85)
print("AUDIT FINISHED - NO INDEX WRITES PERFORMED")
print("=" * 85)
