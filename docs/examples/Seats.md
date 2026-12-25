---
type: Ontology
title: "空席の判定ルール"
description: "空席数が 1 以上なら空席あり、0 なら満席です。空席数がわからなければ判定を保留します。"
---

```jsonld
{
  "@context": {
    "owl": "http://www.w3.org/2002/07/owl#",
    "rdfs": "http://www.w3.org/2000/01/rdf-schema#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "skos": "http://www.w3.org/2004/02/skos/core#",
    "dct": "http://purl.org/dc/terms/",
    "onto": "https://github.com/takeshy/onto-ts#",
    "ex": {
      "@id": "https://example.org/events#",
      "@prefix": true
    }
  },
  "@graph": [
    {
      "@id": "https://example.org/events#",
      "@type": "owl:Ontology"
    },
    {
      "@id": "ex:seatsLeft",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "空席数",
      "rdfs:range": {
        "@id": "xsd:integer"
      }
    },
    {
      "@id": "ex:Event",
      "@type": "owl:Class",
      "onto:property": [
        {
          "@id": "ex:seatsLeft"
        }
      ]
    },
    {
      "@id": "ex:HasSeats",
      "@type": "owl:Class",
      "skos:prefLabel": "空席あり",
      "owl:equivalentClass": {
        "@type": "owl:Restriction",
        "owl:onProperty": {
          "@id": "ex:seatsLeft"
        },
        "owl:someValuesFrom": {
          "@type": "rdfs:Datatype",
          "owl:onDatatype": {
            "@id": "xsd:integer"
          },
          "owl:withRestrictions": {
            "@list": [
              {
                "xsd:minExclusive": 0
              }
            ]
          }
        }
      }
    }
  ]
}
```
